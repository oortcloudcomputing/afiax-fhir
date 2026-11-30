// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import {
  Alert,
  Badge,
  Button,
  Chip,
  Divider,
  Drawer,
  Group,
  Paper,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import type { WithId } from '@medplum/core';
import {
  calculateAge,
  createReference,
  formatCodeableConcept,
  getReferenceString,
  normalizeErrorString,
} from '@medplum/core';
import type {
  ClinicalImpression,
  Coding,
  Condition,
  Encounter,
  Observation,
  Patient,
  Reference,
} from '@medplum/fhirtypes';
import {
  buildKenyaDiagnosis,
  KenyaDiagnosisCertainties,
  KenyaEncounterOrders,
  KnhtsCodeInput,
} from '@medplum/kenya-react';
import { useMedplum } from '@medplum/react';
import { IconCheck, IconPlayerPlay } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OpenVisit } from '../../../hooks/useOpenVisit';
import type { ConsultNote, ConsultSectionKey } from '../../../utils/consult';
import {
  addPhrase,
  ConsultSections,
  EmptyConsultNote,
  findConsultRecord,
  formatConsultNote,
  parseConsultNote,
  saveConsultNote,
} from '../../../utils/consult';
import {
  childAgeMonths,
  flagVitalText,
  latestVitals as latestChartVitals,
  VitalColumns,
  VitalLevelColors,
} from '../../../utils/kenyaChart';
import { sendNurseRequest } from '../../../utils/nurseTasks';
import { canTakeNextStep, getTriagePriority, getVisitStage, moveVisit } from '../../../utils/visits';
import { getKenyaStaffRole } from '../kenyaRoleMenu';

export interface ConsultDrawerProps {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly patient: Patient;
  readonly openVisit: OpenVisit;
  /** Called after the note, diagnoses, orders or the visit change, so the chart reloads. */
  readonly onChanged?: () => void;
}

/** Wait this long after the last keystroke before saving the note. */
const AutosaveDelayMs = 1500;

/**
 * The clinician's consultation in a side panel beside the chart (full screen on a phone), patterned on
 * KenyaEMR 3's visit-note workspace and Epic's SOAP note: the triage at a glance, history and
 * examination with one-tap phrases, ICD-11 diagnoses from KNHTS, orders, the plan, then Finish visit.
 * The note saves itself while the clinician types.
 * @param props - The component props.
 * @param props.opened - Whether the panel is open.
 * @param props.onClose - Closes the panel.
 * @param props.patient - The patient.
 * @param props.openVisit - The patient's visit today.
 * @param props.onChanged - Called after anything in the consultation changes.
 * @returns The drawer.
 */
export function ConsultDrawer({ opened, onClose, patient, openVisit, onChanged }: ConsultDrawerProps): JSX.Element {
  const medplum = useMedplum();
  const isPhone = useMediaQuery('(max-width: 37.5em)');
  const role = getKenyaStaffRole(medplum.getUserConfiguration());
  const { visit } = openVisit;
  const visitId = visit?.id;
  const [record, setRecord] = useState<WithId<ClinicalImpression>>();
  const [note, setNote] = useState<ConsultNote>(EmptyConsultNote);
  const [saved, setSaved] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [vitals, setVitals] = useState<Observation[]>([]);
  const [diagnoses, setDiagnoses] = useState<Condition[]>([]);
  const [busy, setBusy] = useState<'start' | 'finish'>();
  const lastSaved = useRef('');

  const load = useCallback(async (): Promise<void> => {
    if (!visit) {
      return;
    }
    const encounter = getReferenceString(visit);
    const options = { cache: 'no-cache' as const };
    const [found, obs, conditions] = await Promise.all([
      findConsultRecord(medplum, visit),
      medplum.searchResources(
        'Observation',
        { encounter, category: 'vital-signs', _count: '50', _sort: '-date' },
        options
      ),
      medplum.searchResources('Condition', { encounter, _count: '50' }, options),
    ]);
    setRecord(found);
    const parsed = parseConsultNote(found?.note?.[0]?.text);
    setNote(parsed);
    lastSaved.current = formatConsultNote(parsed);
    setSaved('saved');
    setVitals(obs);
    setDiagnoses(conditions);
    // The visit only, so typing (which changes nothing here) never reloads the note
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [medplum, visitId]);

  useEffect(() => {
    if (opened) {
      load().catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err) }));
    }
  }, [opened, load]);

  const saveNote = useCallback(
    async (complete = false): Promise<void> => {
      if (!visit) {
        return;
      }
      const text = formatConsultNote(note);
      if (!complete && text === lastSaved.current) {
        setSaved('saved');
        return;
      }
      setSaved('saving');
      const result = await saveConsultNote(medplum, visit, note, { complete, existing: record });
      lastSaved.current = text;
      setRecord(result);
      setSaved('saved');
    },
    [medplum, visit, note, record]
  );

  // Autosave a moment after the clinician stops typing
  useEffect(() => {
    if (!opened || !visit || formatConsultNote(note) === lastSaved.current) {
      return undefined;
    }
    setSaved('unsaved');
    const timer = setTimeout(() => {
      saveNote().catch((err) => {
        setSaved('unsaved');
        showNotification({ color: 'red', message: normalizeErrorString(err) });
      });
    }, AutosaveDelayMs);
    return () => clearTimeout(timer);
  }, [opened, visit, note, saveNote]);

  const close = (): void => {
    if (saved !== 'saved') {
      saveNote().catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err) }));
    }
    onClose();
  };

  const start = async (): Promise<void> => {
    if (!visit) {
      return;
    }
    setBusy('start');
    try {
      await moveVisit(medplum, visit, 'in-progress');
      await openVisit.reload();
      onChanged?.();
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(undefined);
    }
  };

  const finish = async (): Promise<void> => {
    if (!visit) {
      return;
    }
    setBusy('finish');
    try {
      await saveNote(true);
      await moveVisit(medplum, visit, 'finished');
      await openVisit.reload();
      onChanged?.();
      showNotification({ color: 'green', message: 'Visit finished' });
      onClose();
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(undefined);
    }
  };

  const stage = visit ? getVisitStage(visit.status) : undefined;
  const waiting = visit?.status === 'triaged' || visit?.status === 'arrived';
  const canFinish = visit?.status === 'in-progress' && !!stage && canTakeNextStep(stage, role);
  const priority = visit ? getTriagePriority(visit) : undefined;

  return (
    <Drawer
      opened={opened}
      onClose={close}
      position="right"
      size={isPhone ? '100%' : 'xl'}
      title={
        <Group gap="sm">
          <Text fw={600}>Consultation</Text>
          {visit && <SaveState state={saved} />}
        </Group>
      }
    >
      {!visit && (
        <Alert color="blue">Check the patient in first; the consultation belongs to today&apos;s visit.</Alert>
      )}
      {visit && (
        <Stack gap="lg">
          <Paper withBorder radius="md" p="sm" data-testid="consult-triage">
            <Group gap={6} mb={4}>
              <Text size="sm" fw={600}>
                From triage
              </Text>
              {priority && (
                <Badge color={priority.color} variant="filled" c={priority.color === 'yellow' ? 'dark' : undefined}>
                  {priority.label}
                </Badge>
              )}
            </Group>
            <Text size="sm">{visit.reasonCode?.[0]?.text ?? 'No reason for visit recorded.'}</Text>
            {vitals.length > 0 ? (
              <TriageVitals vitals={vitals} ageMonths={childAgeMonths(patient.birthDate)} />
            ) : (
              <Text size="sm" c="dimmed">
                No vitals recorded in this visit.
              </Text>
            )}
          </Paper>

          {waiting && (
            <Alert color="blue" title="Not started">
              <Stack gap="xs">
                <Text size="sm">Start the consultation so the board shows the patient is with you.</Text>
                <Group>
                  <Button leftSection={<IconPlayerPlay size={16} />} loading={busy === 'start'} onClick={() => start()}>
                    Start consultation
                  </Button>
                </Group>
              </Stack>
            </Alert>
          )}

          {ConsultSections.filter((s) => s.key !== 'plan').map((section) => (
            <NoteSection
              key={section.key}
              sectionKey={section.key}
              note={note}
              setNote={setNote}
              underFive={!!patient.birthDate && calculateAge(patient.birthDate).years < 5}
            />
          ))}

          <Divider />
          <DiagnosisSection
            patient={patient}
            visit={visit}
            diagnoses={diagnoses}
            onAdded={(c) => {
              setDiagnoses((list) => [...list, c]);
              onChanged?.();
            }}
          />

          <Divider />
          <Stack gap="xs">
            <Text fw={600}>Orders</Text>
            <KenyaEncounterOrders encounter={visit} />
          </Stack>
          <AskNurse visit={visit} />

          <Divider />
          <NoteSection sectionKey="plan" note={note} setNote={setNote} />

          {canFinish && (
            <Stack gap={4}>
              {diagnoses.length === 0 && (
                <Text size="sm" c="orange.8">
                  Add at least one diagnosis before finishing; claims and reports need it.
                </Text>
              )}
              <Button size="md" disabled={diagnoses.length === 0} loading={busy === 'finish'} onClick={() => finish()}>
                Finish visit
              </Button>
            </Stack>
          )}
        </Stack>
      )}
    </Drawer>
  );
}

/**
 * A request to nursing in this visit (dressing, nebulise, injection, observe): it lands on the nurse task list.
 * @param props - The component props.
 * @param props.visit - The open visit.
 * @returns The request box.
 */
function AskNurse(props: { readonly visit: WithId<Encounter> }): JSX.Element {
  const { visit } = props;
  const medplum = useMedplum();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const send = (): void => {
    setSending(true);
    sendNurseRequest(medplum, visit, text)
      .then(() => {
        setText('');
        showNotification({ color: 'green', message: 'Sent to the nurse task list' });
      })
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err) }))
      .finally(() => setSending(false));
  };
  return (
    <Group align="flex-end" gap="xs" wrap="nowrap">
      <TextInput
        style={{ flex: 1 }}
        label="Ask the nurse"
        placeholder="e.g. Dress the wound, nebulise, observe for 1 hour"
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
      />
      <Button variant="light" disabled={!text.trim()} loading={sending} onClick={send}>
        Send
      </Button>
    </Group>
  );
}

function SaveState({ state }: { readonly state: 'saved' | 'saving' | 'unsaved' }): JSX.Element {
  const label = { saved: 'Saved', saving: 'Saving…', unsaved: 'Not saved yet' }[state];
  return (
    <Text size="xs" c="dimmed" data-testid="consult-save-state">
      {label}
    </Text>
  );
}

interface NoteSectionProps {
  readonly sectionKey: ConsultSectionKey;
  readonly note: ConsultNote;
  readonly setNote: (update: (n: ConsultNote) => ConsultNote) => void;
  /** IMNCI phrases (general danger signs) apply to children under five only. */
  readonly underFive?: boolean;
}

function NoteSection({ sectionKey, note, setNote, underFive }: NoteSectionProps): JSX.Element {
  const section = ConsultSections.find((s) => s.key === sectionKey) as (typeof ConsultSections)[number];
  const phrases = section.phrases.filter((p) => !p.underFive || underFive);
  return (
    <Stack gap={6}>
      <Textarea
        label={section.label}
        description={section.description}
        autosize
        minRows={3}
        value={note[section.key]}
        onChange={(e) => {
          const value = e.currentTarget.value;
          setNote((n) => ({ ...n, [section.key]: value }));
        }}
        data-testid={`consult-${section.key}`}
      />
      <Group gap={6}>
        {phrases.map((p) => (
          <Chip
            key={p.label}
            checked={false}
            size="sm"
            variant="outline"
            onClick={() => setNote((n) => ({ ...n, [section.key]: addPhrase(n[section.key], p.text) }))}
          >
            + {p.label}
          </Chip>
        ))}
      </Group>
    </Stack>
  );
}

interface DiagnosisSectionProps {
  readonly patient: Patient;
  readonly visit: WithId<Encounter>;
  readonly diagnoses: Condition[];
  readonly onAdded: (condition: Condition) => void;
}

function DiagnosisSection({ patient, visit, diagnoses, onAdded }: DiagnosisSectionProps): JSX.Element {
  const medplum = useMedplum();
  const [code, setCode] = useState<Coding>();
  const [certainty, setCertainty] = useState<string>('provisional');
  const [busy, setBusy] = useState(false);

  const add = async (): Promise<void> => {
    if (!code) {
      return;
    }
    setBusy(true);
    try {
      const profile = medplum.getProfile();
      const condition = await medplum.createResource(
        buildKenyaDiagnosis({
          patient,
          encounter: visit,
          code,
          verification: certainty,
          recorder: profile ? (createReference(profile) as Reference) : undefined,
        })
      );
      onAdded(condition);
      setCode(undefined);
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap="xs">
      <Text fw={600}>Diagnosis</Text>
      {diagnoses.length > 0 && (
        <Stack gap={4} data-testid="consult-diagnoses">
          {diagnoses.map((c) => (
            <Group key={c.id} gap={6}>
              <IconCheck size={16} color="var(--mantine-color-green-7)" />
              <Text size="sm">{formatCodeableConcept(c.code)}</Text>
              <Badge size="sm" variant="light" color="gray">
                {certaintyLabel(c)}
              </Badge>
            </Group>
          ))}
        </Stack>
      )}
      <KnhtsCodeInput kind="diagnosis" label="Add a diagnosis (ICD-11)" value={code} onChange={setCode} />
      <Group align="flex-end" gap="xs">
        <Select
          label="Certainty"
          data={KenyaDiagnosisCertainties.map((c) => ({ value: c.value, label: c.label }))}
          value={certainty}
          onChange={(v) => setCertainty(v ?? 'provisional')}
          allowDeselect={false}
          style={{ flex: 1 }}
        />
        <Button variant="light" disabled={!code} loading={busy} onClick={() => add()}>
          Add diagnosis
        </Button>
      </Group>
    </Stack>
  );
}

function certaintyLabel(condition: Condition): string {
  const code = condition.verificationStatus?.coding?.[0]?.code;
  return KenyaDiagnosisCertainties.find((c) => c.value === code)?.label.split(' (')[0] ?? code ?? '';
}

/**
 * The latest reading of each vital sign, e.g. "Temperature 38.2 Cel · Pulse 96 /min".
 * @param vitals - The visit's vital-sign Observations, newest first.
 * @returns One line.
 */
/**
 * The visit's latest vitals as chips, abnormal ones amber and critical ones red.
 * @param props - The component props.
 * @param props.vitals - The visit's vital-sign Observations.
 * @param props.ageMonths - A child's age in months; undefined for an adult.
 * @returns The chips.
 */
function TriageVitals(props: { readonly vitals: Observation[]; readonly ageMonths?: number }): JSX.Element {
  const latest = latestChartVitals(props.vitals);
  return (
    <Group gap={6}>
      {VitalColumns.filter((c) => latest[c.key]).map((c) => {
        const flag = flagVitalText(c.key, latest[c.key].value, props.ageMonths);
        const color = flag ? VitalLevelColors[flag.level] : undefined;
        return (
          <Badge
            key={c.key}
            tt="none"
            variant={color ? 'filled' : 'light'}
            color={color ?? 'gray'}
            title={flag?.label}
            data-vital-level={flag?.level}
          >
            {c.label} {latest[c.key].value} {c.unit}
            {color && flag?.label ? ` · ${flag.label}` : ''}
          </Badge>
        );
      })}
    </Group>
  );
}
