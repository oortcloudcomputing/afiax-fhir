// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type * as Preset from '@docusaurus/preset-classic';
import type { Config } from '@docusaurus/types';
import { themes as prismThemes } from 'prism-react-renderer';

const config: Config = {
  title: 'Afiax Developers',
  tagline: 'Build your medical app. The hard part is done.',
  url: 'https://www.fhirdocs.afiax.africa',
  baseUrl: '/',
  trailingSlash: false,
  onBrokenLinks: 'warn',
  onBrokenAnchors: 'warn',
  onDuplicateRoutes: 'warn',
  favicon: 'img/afiax-mark.svg',
  organizationName: 'oortcloudcomputing',
  projectName: 'afiax-fhir',

  // Set this to true to enable the faster experimental build mode.
  // https://github.com/facebook/docusaurus/issues/10556
  future: {
    v4: true,
    experimental_faster: true,
  },

  // Even if you don't use internationalization, you can use this field to set
  // useful metadata like html lang. For example, if your site is Chinese, you
  // may want to replace "en" with "zh-Hans".
  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },

  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.ts',
          editUrl: 'https://github.com/oortcloudcomputing/afiax-fhir/blob/kenya/packages/docs/',
          async sidebarItemsGenerator({ defaultSidebarItemsGenerator, ...args }) {
            let items = await defaultSidebarItemsGenerator(args);
            items = items.filter((e) => !(e.type === 'doc' && e.id.endsWith('index')));
            return items;
          },
          showLastUpdateTime: true,
        },
        // The blog/ folder holds upstream Medplum company posts; it is not published on the Afiax site.
        blog: false,
        theme: {
          customCss: './src/css/custom.css',
        },
      },
    ],
  ],

  headTags: [
    {
      tagName: 'link',
      attributes: {
        rel: 'apple-touch-icon',
        sizes: '180x180',
        href: '/img/afiax-mark.svg',
      },
    },
    {
      tagName: 'link',
      attributes: {
        rel: 'manifest',
        href: '/manifest.json',
      },
    },
  ],

  themeConfig: {
    navbar: {
      logo: {
        alt: 'Afiax FHIR',
        src: 'img/logo.svg',
        width: 196,
        height: 44,
      },
      items: [
        { to: '/docs/my-afiax', label: 'Build on My Afiax', position: 'left' },
        { to: '/docs/connect', label: 'Connect an EHR', position: 'left' },
        { to: '/docs/tutorials', label: 'Tutorials', position: 'left' },
        { to: '/docs/products', label: 'Products', position: 'left' },
        { to: '/docs/api', label: 'API', position: 'left' },
        {
          to: 'https://account.oortcloudcomputing.co.ke/portal',
          label: 'My account',
          position: 'right',
          className: 'button button--outline button--primary navbar-btn navbar-btn-outlined',
        },
        {
          to: 'https://account.oortcloudcomputing.co.ke/signup?for=me&uses=developer',
          label: 'Create a free project',
          position: 'right',
          className: 'button button--primary navbar-btn navbar-btn-filled',
        },
      ],
    },
    footer: {
      links: [
        {
          title: 'Build',
          items: [
            { label: 'Build on My Afiax', to: '/docs/my-afiax' },
            { label: 'Connect an EHR', to: '/docs/connect' },
            { label: 'Quickstart', to: '/docs/quickstart' },
            { label: 'Tutorials', to: '/docs/tutorials' },
            { label: 'API reference', to: '/docs/api' },
          ],
        },
        {
          title: 'What you build on',
          items: [
            { label: 'Products', to: '/docs/products' },
            { label: 'Kenya pack', to: '/docs/country-packs/kenya' },
            { label: 'Afiax Cloud', to: '/docs/afiax-cloud' },
            { label: 'Plans', to: '/docs/afiax-cloud/plans-and-onboarding' },
            { label: 'Security', to: '/security' },
          ],
        },
        {
          title: 'Company',
          items: [
            { label: 'Afiax', to: 'https://www.afiax.africa' },
            { label: 'Oortcloud Developers', to: 'https://developers.oortcloudcomputing.co.ke' },
            { label: 'GitHub', to: 'https://github.com/oortcloudcomputing/afiax-fhir' },
            { label: 'Contribute', to: '/docs/contributing' },
            { label: 'Contact', to: '/contact' },
          ],
        },
      ],
      copyright: `© ${new Date().getFullYear()} Oortcloud Computing. Afiax FHIR is built on Medplum open-source software.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
    },
    image: 'img/afiax-mark.svg',
  } satisfies Preset.ThemeConfig,
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: 'throw',
    },
  },
  themes: ['@docusaurus/theme-mermaid'],
};

export default config;
