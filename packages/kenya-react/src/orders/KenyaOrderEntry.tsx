// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import {
  Button,
  Group,
  NativeSelect,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { showNotification } from '@mantine/notifications';
import type { KenyaCdsAlert, KenyaOrderCategoryCode } from '@medplum/core';
import {
  calculateAge,
  getKenyaFrequency,
  getKenyaOrderCategory,
  getKenyaPrescriptionCode,
  KenyaDepartments,
  KenyaDoseUnits,
  KenyaFrequencies,
  KenyaOrderCategories,
  KenyaRoutes,
  normalizeErrorString,
} from '@medplum/core';
import type { Basic, Coding, Encounter, MedicationRequest, Parameters, Patient, Reference } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { IconStar, IconStarFilled, IconX } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { CdsAlertList } from '../clinical/CdsAlertList';
import { parseCdsAlerts } from '../clinical/clinical-utils';
import type { KnhtsSearchKind } from '../coding/KnhtsCodeInput';
import { KnhtsCodeInput } from '../coding/KnhtsCodeInput';
import type { KenyaDosePatient, KenyaDoseSuggestion } from './kenya-dose-guide';
import { getKenyaDoseWarning, suggestKenyaDose } from './kenya-dose-guide';
import type { KenyaOrderFavourite } from './kenya-order-favourites';
import {
  addKenyaOrderFavourite,
  formatKenyaOrderFavourite,
  getKenyaOrderFavouriteKey,
  parseKenyaOrderFavourites,
  readKenyaOrderFavourites,
  removeKenyaOrderFavourite,
  saveKenyaOrderFavourites,
} from './kenya-order-favourites';
import { suggestKenyaDispenseQuantity, suggestKenyaDoseDefaults } from './kenya-prescribing';

/** LOINC body weight. */
const BodyWeightLoinc = '29463-7';

const searchKindByCategory: Record<KenyaOrderCategoryCode, KnhtsSearchKind> = {
  medication: 'medication',
  laboratory: 'laboratory',
  radiology: 'radiology',
  physiotherapy: 'intervention',
  nutrition: 'intervention',
  'social-work': 'intervention',
  counselling: 'intervention',
};

export interface KenyaOrderEntryProps {
  /** The (active) encounter the order belongs to. */
  readonly encounter: Encounter;
  /** Called after an order is placed. */
  readonly onPlaced?: () => void;
}

/**
 * Kenya order entry (DHA FUNC-CPOE-001): orders in every attested category, coded from KNHTS, sent with
 * Encounter/$kenya-order, which routes each to its department queue and raises its charge. A medicine
 * is checked against the patient's record ($cds-check) as soon as it is chosen; a high-severity alert
 * needs a written reason to override.
 * @param props - The component props.
 * @returns The order form.
 */
export function KenyaOrderEntry(props: KenyaOrderEntryProps): JSX.Element {
  const { encounter, onPlaced } = props;
  const medplum = useMedplum();
  const [categoryCode, setCategoryCode] = useState<KenyaOrderCategoryCode>('medication');
  const [code, setCode] = useState<Coding>();
  const [priority, setPriority] = useState<string>('routine');
  const [note, setNote] = useState('');
  const [dosage, setDosage] = useState('');
  const [doseValue, setDoseValue] = useState<number | string>('');
  const [doseUnit, setDoseUnit] = useState('');
  const [frequency, setFrequency] = useState('');
  const [route, setRoute] = useState('');
  // Undefined until the prescriber types a quantity; until then it is worked out from the dose
  const [typedQuantity, setTypedQuantity] = useState<number | string>();
  const [duration, setDuration] = useState<number | string>('');
  // CDS alerts for the chosen medicine, keyed by its code so a stale result is never shown
  const [checked, setChecked] = useState<{ code: string; alerts: KenyaCdsAlert[] }>();
  const [override, setOverride] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const favourites = useKenyaOrderFavourites();
  const [managing, setManaging] = useState(false);
  const category = getKenyaOrderCategory(categoryCode);
  const isMedication = categoryCode === 'medication';
  // Age and latest weight, for suggested doses (children are dosed by weight)
  const [dosePatient, setDosePatient] = useState<KenyaDosePatient>({});
  const [suggestion, setSuggestion] = useState<{ code: string; dose?: KenyaDoseSuggestion }>();

  useEffect(() => {
    const ref = encounter.subject?.reference;
    if (!ref?.startsWith('Patient/')) {
      return;
    }
    Promise.all([
      medplum.readReference<Patient>({ reference: ref }).catch(() => undefined),
      medplum
        .searchOne('Observation', { subject: ref, code: `http://loinc.org|${BodyWeightLoinc}`, _sort: '-date' })
        .catch(() => undefined),
    ])
      .then(([patient, weight]) => {
        const age = patient?.birthDate ? calculateAge(patient.birthDate) : undefined;
        const kg = weight?.valueQuantity?.value;
        let weightKg: number | undefined;
        if (typeof kg === 'number') {
          weightKg = weight?.valueQuantity?.unit === 'g' ? kg / 1000 : kg;
        }
        setDosePatient({ ageYears: age?.years, ageMonths: age?.months, weightKg });
      })
      .catch(console.error);
  }, [medplum, encounter.subject?.reference]);

  // Check a medicine against the patient's record as soon as it is chosen (before it is signed)
  useEffect(() => {
    if (!isMedication || !code?.code) {
      return;
    }
    const draft: MedicationRequest = {
      resourceType: 'MedicationRequest',
      status: 'active',
      intent: 'order',
      subject: encounter.subject as MedicationRequest['subject'],
      medicationCodeableConcept: { coding: [code], text: code.display },
    };
    medplum
      .post<Parameters>(medplum.fhirUrl('MedicationRequest', '$cds-check'), draft)
      .then((result) => setChecked({ code: code.code as string, alerts: parseCdsAlerts(result) }))
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
  }, [medplum, encounter.subject, isMedication, code]);

  const alerts = isMedication && checked && checked.code === code?.code ? checked.alerts : undefined;
  const needsOverride = !!alerts?.some((a) => a.severity === 'high');
  const dose = typeof doseValue === 'number' && doseValue > 0 ? doseValue : undefined;
  const days = typeof duration === 'number' && duration > 0 ? duration : undefined;
  const isStat = !!getKenyaFrequency(frequency)?.once;
  const quantity = typedQuantity ?? suggestKenyaDispenseQuantity(dose, doseUnit, frequency, days) ?? '';
  // A complete structured dose makes the prescription conform to the DHA eRx profile (ADR-016)
  const doseIncomplete =
    isMedication &&
    (!dose ||
      !doseUnit ||
      !frequency ||
      !route ||
      !(typeof quantity === 'number' && quantity > 0) ||
      (!isStat && !days));
  const missing = !code || doseIncomplete || (needsOverride && override.trim().length < 10) || submitting;
  const current: KenyaOrderFavourite | undefined = code
    ? {
        category: categoryCode,
        code,
        priority,
        ...(isMedication
          ? {
              doseValue: dose,
              doseUnit: doseUnit || undefined,
              frequency: frequency || undefined,
              route: route || undefined,
              durationDays: isStat ? undefined : days,
              quantity: typeof typedQuantity === 'number' && typedQuantity > 0 ? typedQuantity : undefined,
              dosageText: dosage.trim() || undefined,
            }
          : {}),
        note: note.trim() || undefined,
      }
    : undefined;
  const isFavourite =
    !!current && favourites.list.some((f) => getKenyaOrderFavouriteKey(f) === getKenyaOrderFavouriteKey(current));

  /**
   * Fills the form from a favourite. Nothing is placed: the clinician checks it and presses Place order.
   * @param favourite - The favourite to use.
   */
  function applyFavourite(favourite: KenyaOrderFavourite): void {
    reset();
    setCategoryCode(favourite.category);
    setCode(favourite.code);
    setPriority(favourite.priority ?? 'routine');
    setNote(favourite.note ?? '');
    if (favourite.category === 'medication') {
      setDoseValue(favourite.doseValue ?? '');
      setDoseUnit(favourite.doseUnit ?? '');
      setFrequency(favourite.frequency ?? '');
      setRoute(favourite.route ?? '');
      setDuration(favourite.durationDays ?? '');
      setTypedQuantity(favourite.quantity);
      setDosage(favourite.dosageText ?? '');
    }
  }

  function reset(): void {
    setCode(undefined);
    setSuggestion(undefined);
    setNote('');
    setDosage('');
    setDoseValue('');
    setDoseUnit('');
    setFrequency('');
    setRoute('');
    setTypedQuantity(undefined);
    setDuration('');
    setOverride('');
  }

  function submit(): void {
    if (!code || !category) {
      return;
    }
    const parameter: Parameters['parameter'] = [
      { name: 'category', valueCode: categoryCode },
      { name: 'code', valueCoding: code },
      { name: 'priority', valueCode: priority },
    ];
    if (note.trim()) {
      parameter.push({ name: 'note', valueString: note.trim() });
    }
    if (isMedication) {
      if (dosage.trim()) {
        parameter.push({ name: 'dosageText', valueString: dosage.trim() });
      }
      parameter.push(
        { name: 'doseValue', valueDecimal: dose as number },
        { name: 'doseUnit', valueCode: doseUnit },
        { name: 'frequency', valueCode: frequency },
        { name: 'route', valueCode: route }
      );
      if (typeof quantity === 'number') {
        parameter.push({ name: 'quantity', valueDecimal: quantity });
      }
      if (typeof duration === 'number' && !isStat) {
        parameter.push({ name: 'durationDays', valueInteger: duration });
      }
      if (needsOverride) {
        parameter.push({ name: 'overrideReason', valueString: override.trim() });
      }
    }
    setSubmitting(true);
    medplum
      .post<Parameters>(medplum.fhirUrl('Encounter', encounter.id as string, '$kenya-order'), {
        resourceType: 'Parameters',
        parameter,
      })
      .then(async (result) => {
        // Show the prescription code, which the patient can take to any pharmacy
        const reference = result?.parameter?.find((p) => p.name === 'order')?.valueReference as
          | Reference<MedicationRequest>
          | undefined;
        const prescription =
          isMedication && reference?.reference?.startsWith('MedicationRequest/')
            ? await medplum.readReference(reference).catch(() => undefined)
            : undefined;
        const prescriptionCode = prescription ? getKenyaPrescriptionCode(prescription) : undefined;
        showNotification({
          color: 'green',
          message: `${category.display} order sent to ${KenyaDepartments[category.department]}${
            prescriptionCode ? `. Prescription code ${prescriptionCode}` : ''
          }`,
        });
        reset();
        onPlaced?.();
      })
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }))
      .finally(() => setSubmitting(false));
  }

  return (
    <Stack gap="sm">
      {favourites.list.length > 0 && (
        <Stack gap={4} data-testid="kenya-order-favourites">
          <Group justify="space-between" gap="xs">
            <Text size="sm" fw={500}>
              My favourites
            </Text>
            <Button variant="subtle" size="compact-sm" onClick={() => setManaging((m) => !m)}>
              {managing ? 'Done' : 'Edit'}
            </Button>
          </Group>
          <Group gap="xs">
            {favourites.list.map((f) => (
              <Button
                key={getKenyaOrderFavouriteKey(f)}
                variant={managing ? 'outline' : 'light'}
                color={managing ? 'red' : undefined}
                radius="xl"
                size="sm"
                h={40}
                rightSection={managing ? <IconX size={14} /> : undefined}
                aria-label={managing ? `Remove ${formatKenyaOrderFavourite(f)}` : formatKenyaOrderFavourite(f)}
                onClick={() => (managing ? favourites.remove(f) : applyFavourite(f))}
              >
                {formatKenyaOrderFavourite(f)}
              </Button>
            ))}
          </Group>
        </Stack>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2 }}>
        <Select
          label="Order type"
          data={KenyaOrderCategories.map((c) => ({ value: c.code, label: c.display }))}
          value={categoryCode}
          onChange={(v) => {
            setCategoryCode((v as KenyaOrderCategoryCode) ?? 'medication');
            reset();
          }}
          allowDeselect={false}
        />
        <Select
          label="Priority"
          data={[
            { value: 'routine', label: 'Routine' },
            { value: 'urgent', label: 'Urgent' },
            { value: 'stat', label: 'STAT (immediately)' },
          ]}
          value={priority}
          onChange={(v) => setPriority(v ?? 'routine')}
          allowDeselect={false}
        />
      </SimpleGrid>
      <KnhtsCodeInput
        key={categoryCode}
        kind={searchKindByCategory[categoryCode]}
        label={isMedication ? 'Medicine (KNHTS HPT registry)' : `${category?.display} (KNHTS)`}
        required
        value={code}
        onChange={(value) => {
          setCode(value);
          setOverride('');
          if (isMedication) {
            // Prefill the usual dose for this patient (age, weight); every field stays editable
            const suggested = suggestKenyaDose(value?.display, dosePatient);
            setSuggestion(value?.code ? { code: value.code, dose: suggested } : undefined);
            setTypedQuantity(undefined);
            if (suggested) {
              setDoseValue(suggested.doseValue);
              setDoseUnit(suggested.doseUnit);
              setFrequency(suggested.frequency);
              setRoute(suggested.route);
              setDuration(suggested.durationDays ?? '');
            } else {
              // Route and unit from the product name ("... Oral Capsule")
              const defaults = suggestKenyaDoseDefaults(value?.display);
              setRoute(defaults.route ?? '');
              setDoseUnit(defaults.unit ?? '');
            }
          }
        }}
      />
      {isMedication && (
        <>
          <SimpleGrid cols={{ base: 2, sm: 4 }}>
            <NumberInput label="Dose" required min={0} decimalScale={3} value={doseValue} onChange={setDoseValue} />
            <NativeSelect
              label="Unit"
              required
              data={[
                { value: '', label: 'Choose…' },
                ...KenyaDoseUnits.map((u) => ({ value: u.code, label: u.display })),
              ]}
              value={doseUnit}
              onChange={(e) => setDoseUnit(e.currentTarget.value)}
            />
            <NativeSelect
              label="Frequency"
              required
              data={[
                { value: '', label: 'Choose…' },
                ...KenyaFrequencies.map((f) => ({ value: f.code, label: f.display })),
              ]}
              value={frequency}
              onChange={(e) => setFrequency(e.currentTarget.value)}
            />
            <NativeSelect
              label="Route"
              required
              data={[{ value: '', label: 'Choose…' }, ...KenyaRoutes.map((r) => ({ value: r.code, label: r.display }))]}
              value={route}
              onChange={(e) => setRoute(e.currentTarget.value)}
            />
          </SimpleGrid>
          <SimpleGrid cols={2}>
            <NumberInput
              label="Duration (days)"
              required={!isStat}
              disabled={isStat}
              min={1}
              allowDecimal={false}
              value={isStat ? '' : duration}
              onChange={setDuration}
            />
            <NumberInput label="Quantity to dispense" required min={1} value={quantity} onChange={setTypedQuantity} />
          </SimpleGrid>
          <TextInput
            label="Instructions for the patient"
            description="Optional. Written from the dose above if left empty."
            placeholder="e.g. Take with food"
            value={dosage}
            onChange={(e) => setDosage(e.currentTarget.value)}
          />
          {suggestion?.code === code?.code && suggestion?.dose && (
            <Text size="sm" c="blue.8" data-testid="dose-suggestion">
              Suggested: {suggestion.dose.basis}. {suggestion.dose.note ? `${suggestion.dose.note}. ` : ''}Check it and
              change any field.
            </Text>
          )}
          {suggestion?.code === code?.code &&
            !suggestion?.dose &&
            dosePatient.ageYears !== undefined &&
            dosePatient.ageYears < 12 &&
            dosePatient.weightKg === undefined && (
              <Text size="sm" c="orange.8">
                No weight recorded: record the child&apos;s weight for a suggested dose.
              </Text>
            )}
          {getKenyaDoseWarning(dose, doseUnit) && (
            <Text size="sm" c="red" fw={600} data-testid="dose-warning">
              {getKenyaDoseWarning(dose, doseUnit)}
            </Text>
          )}
          {dose && doseUnit && frequency && route && (
            <Text size="sm" c="dimmed">
              {dose} {doseUnit} · {getKenyaFrequency(frequency)?.display} ·{' '}
              {KenyaRoutes.find((r) => r.code === route)?.display}
              {!isStat && days ? ` · ${days} days` : ''}
            </Text>
          )}
        </>
      )}
      <Textarea
        label="Clinical note"
        autosize
        minRows={1}
        value={note}
        onChange={(e) => setNote(e.currentTarget.value)}
      />
      {alerts && <CdsAlertList alerts={alerts} emptyText="No allergy, interaction or contraindication alerts." />}
      {needsOverride && (
        <Textarea
          label="Reason for prescribing despite the alert"
          description="Required for high-severity alerts (at least 10 characters). Recorded with the order."
          required
          value={override}
          onChange={(e) => setOverride(e.currentTarget.value)}
        />
      )}
      <Group justify="flex-end">
        <Button
          variant="subtle"
          leftSection={isFavourite ? <IconStarFilled size={16} /> : <IconStar size={16} />}
          disabled={!current || isFavourite || favourites.saving}
          onClick={() => current && favourites.add(current)}
        >
          {isFavourite ? 'In favourites' : 'Save as favourite'}
        </Button>
        <Button onClick={submit} disabled={missing} loading={submitting}>
          {needsOverride ? 'Override and place order' : 'Place order'}
        </Button>
      </Group>
    </Stack>
  );
}

interface KenyaOrderFavouritesState {
  readonly list: KenyaOrderFavourite[];
  readonly saving: boolean;
  readonly add: (favourite: KenyaOrderFavourite) => void;
  readonly remove: (favourite: KenyaOrderFavourite) => void;
}

/**
 * The signed-in user's order favourites, kept on the server so they follow the user between the
 * phone and the desk.
 * @returns The favourites and functions to change them.
 */
function useKenyaOrderFavourites(): KenyaOrderFavouritesState {
  const medplum = useMedplum();
  const [resource, setResource] = useState<Basic>();
  const [list, setList] = useState<KenyaOrderFavourite[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    readKenyaOrderFavourites(medplum)
      .then((basic) => {
        setResource(basic);
        setList(parseKenyaOrderFavourites(basic));
      })
      // Favourites are a convenience: without them the order form still works
      .catch(() => setList([]));
  }, [medplum]);

  const save = useCallback(
    (next: KenyaOrderFavourite[], message: string) => {
      const previous = list;
      setList(next);
      setSaving(true);
      saveKenyaOrderFavourites(medplum, resource, next)
        .then((saved) => {
          setResource(saved);
          showNotification({ message });
        })
        .catch((err) => {
          setList(previous);
          showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false });
        })
        .finally(() => setSaving(false));
    },
    [medplum, resource, list]
  );

  return {
    list,
    saving,
    add: (favourite) => save(addKenyaOrderFavourite(list, favourite), 'Saved to your favourites'),
    remove: (favourite) => save(removeKenyaOrderFavourite(list, favourite), 'Removed from your favourites'),
  };
}
