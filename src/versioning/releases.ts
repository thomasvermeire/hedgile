/**
 * Release notes, newest first. Filled from Laimonade's done items when a release is cut
 * (see "Cutting a release" in README.md). Each release lists what changed since the one below it.
 */
export type ChangeType = 'story' | 'bug' | 'improvement';

export type Change = {
  type: ChangeType;
  title: string;
  /** Laimonade backlog item id; null for work that was not tracked there. */
  laimonadeId: string | null;
};

export type Release = {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  changes: Change[];
};

export const releases: Release[] = [
  {
    version: '0.3.30',
    date: '2026-12-14',
    changes: [
      {
        type: 'story',
        title:
          "Invoice page: terms and price match, the printed invoice's payable %, unit price against the QP average, charges, penalty, provisional %, currency, incoterm, origin and due date against the contract",
        laimonadeId: '6b1d7e86a7205b203ed2eeb2',
      },
    ],
  },
  {
    version: '0.3.29',
    date: '2026-12-14',
    changes: [
      {
        type: 'improvement',
        title:
          "Invoice page: two-step match, the provisional invoice against the delivery's declared figures and the final invoice against the lots, with deviations against tolerance and double-invoicing checks",
        laimonadeId: '6b1d7e9ba7205b203ed2ef37',
      },
    ],
  },
  {
    version: '0.3.28',
    date: '2026-12-14',
    changes: [
      {
        type: 'story',
        title:
          "Impurity penalties: rejection-limit warning on the lot and contract, and the buyer's reject or accept decision (with extra costs), recorded in the audit trail",
        laimonadeId: '6b1e8e1aa7205b203ed7af54',
      },
    ],
  },
  {
    version: '0.3.27',
    date: '2026-12-14',
    changes: [
      {
        type: 'story',
        title:
          'Recalculate the invoice from its own inputs: printed and recalculated figures side by side, differences beyond the Settings tolerance highlighted',
        laimonadeId: '6b1d7e73a7205b203ed2edd4',
      },
    ],
  },
  {
    version: '0.3.26',
    date: '2026-12-14',
    changes: [
      {
        type: 'story',
        title:
          'Shipment references on the delivery (B/L number and date, vessel, shipment number, place of loading), read from invoices, and the delivery an invoice covers proposed by its matching reference',
        laimonadeId: '6b1e8e06a7205b203ed7a7d2',
      },
    ],
  },
  {
    version: '0.3.25',
    date: '2026-12-14',
    changes: [
      {
        type: 'story',
        title:
          'Penalty engine: impurity penalties per lot from the assays, provisional and final side by side, deducted from contract values and valuation runs',
        laimonadeId: '6b1e8e41a7205b203ed7afde',
      },
    ],
  },
  {
    version: '0.3.24',
    date: '2026-12-14',
    changes: [
      {
        type: 'story',
        title:
          'Confirm invoice draft: every read field is stored on the provisional invoice, and the invoice is linked to a delivery (picked, or created with the invoice figures as declared)',
        laimonadeId: '6b1d7e71a7205b203ed2edb7',
      },
    ],
  },
  {
    version: '0.3.23',
    date: '2026-12-14',
    changes: [
      {
        type: 'story',
        title:
          'Sales contract document kind: Claude reads a sales contract PDF (incoterm, named place, version, country of origin) and you confirm it into a sales contract',
        laimonadeId: '6b1f157907180efe558d3dd1',
      },
    ],
  },
  {
    version: '0.3.22',
    date: '2026-12-14',
    changes: [
      {
        type: 'bug',
        title:
          'Confirming a contract draft is all or nothing and stays within the Cloudflare limit; confirming it again never makes a second contract',
        laimonadeId: '6b1f1132ce43b9a922931e02',
      },
    ],
  },
  {
    version: '0.3.21',
    date: '2026-12-14',
    changes: [
      {
        type: 'story',
        title:
          'Inbound delivery: declared quantity and assays drive exposure until outturn lots exist',
        laimonadeId: '6b1e8df8a7205b203ed7a793',
      },
    ],
  },
  {
    version: '0.3.20',
    date: '2026-12-14',
    changes: [
      {
        type: 'bug',
        title:
          'A contract draft QP on a named month (month average, e.g. cobalt April 2019) is kept as a month average when the draft is confirmed',
        laimonadeId: '6b1f1136ce43b9a922931ec5',
      },
    ],
  },
  {
    version: '0.3.19',
    date: '2026-12-13',
    changes: [
      {
        type: 'bug',
        title:
          'Claude finds a contract by our reference (e.g. P118317), their contract number or their reference',
        laimonadeId: '6b1f1137ce43b9a922931f68',
      },
    ],
  },
  {
    version: '0.3.18',
    date: '2026-12-13',
    changes: [
      {
        type: 'story',
        title: 'Contract: add incoterm (rule, named place, version) and country of origin',
        laimonadeId: '6b1e8c01a7205b203ed79348',
      },
      {
        type: 'story',
        title: 'Contract type spot/term, with an automatic call-off on spot contracts',
        laimonadeId: '6b1e8cfaa7205b203ed79d42',
      },
      {
        type: 'story',
        title: 'Call-off: quantity basis (wet, dry or contained metal)',
        laimonadeId: '6b1e8cfba7205b203ed79d6d',
      },
      {
        type: 'story',
        title: "Add 'Contractual' as a quality stage between Typical and Provisional",
        laimonadeId: '6b1e9159a7205b203ed80c1e',
      },
      {
        type: 'story',
        title:
          'Impurity penalty schedule on the contract: data model, UI, contract reading and audit',
        laimonadeId: '6b1d7e85a7205b203ed2ee87',
      },
      {
        type: 'story',
        title: 'Provisional invoice document kind with its header fields',
        laimonadeId: '6b1d7e51a7205b203ed2ecc6',
      },
      {
        type: 'story',
        title: 'Invoice draft: weights and contained metals',
        laimonadeId: '6b1d7e5fa7205b203ed2ed3e',
      },
      {
        type: 'story',
        title: 'Invoice draft: metal price lines, charge lines and totals',
        laimonadeId: '6b1d7e60a7205b203ed2ed58',
      },
      {
        type: 'story',
        title: 'Keep the reading rules when resetting demo data',
        laimonadeId: '6b1e9b14a7205b203ed8462f',
      },
    ],
  },
  {
    version: '0.3.17',
    date: '2026-12-13',
    changes: [
      {
        type: 'bug',
        title:
          'Pricing lines left blank after a contract save (Cloudflare subrequest limit); valuation runs no longer grow past it with the book',
        laimonadeId: null,
      },
      {
        type: 'improvement',
        title:
          'What an action could not finish, and why, is shown on the page and in Claude tool results',
        laimonadeId: null,
      },
    ],
  },
  {
    version: '0.3.16',
    date: '2026-12-12',
    changes: [
      {
        type: 'story',
        title: 'Contract Documents tab: + Attach PDF',
        laimonadeId: '6b1d01aea7205b203ecfc60f',
      },
      {
        type: 'story',
        title:
          'Other pricing conditions: lump sums added to or deducted from the contract (+ Add pricing condition)',
        laimonadeId: '6b1d0130a7205b203ecfc288',
      },
      {
        type: 'story',
        title: 'Settings > Calendars: count publication days for a chosen price source',
        laimonadeId: '6b1d03d7a7205b203ecfd7cc',
      },
      {
        type: 'improvement',
        title:
          'Contract tab bar: Pricing lines and Hedging lines next to Pricing conditions; More menu in a fixed order',
        laimonadeId: '6b1d012da7205b203ecfc25e',
      },
      {
        type: 'improvement',
        title:
          'Contract page: no Overview tab; its dates and provenance are the last card of the Header tab',
        laimonadeId: '6b1d01a0a7205b203ecfc5e8',
      },
    ],
  },
  {
    version: '0.3.15',
    date: '2026-12-12',
    changes: [
      {
        type: 'bug',
        title:
          'An event-dependent QP with no confirmed holding title date stays an Estimated QP, also when lots carry their own delivery dates; "QP confirmed" only shows once every line is resolved and confirmed',
        laimonadeId: '6b1cfcfba7205b203ecfad32',
      },
      {
        type: 'bug',
        title:
          'Pricing lines and Hedging lines tabs: every metal table shares the same column widths, so columns line up across metals',
        laimonadeId: '6b1cfd21a7205b203ecfaeac',
      },
      {
        type: 'improvement',
        title:
          "Hedging lines tab: reversed / reversal pairs that net out are hidden until the subtotal's history button shows them",
        laimonadeId: '6b1cfe08a7205b203ecfb0a9',
      },
    ],
  },
  {
    version: '0.3.14',
    date: '2026-12-11',
    changes: [
      {
        type: 'bug',
        title:
          'Contract Pricing lines tab has one section per metal (provisional then final); Hedging lines tab groups lines per metal under Fixed / Not yet fixed subtotals with a total',
        laimonadeId: '6b1c50ff5e5afaafde37f9a4',
      },
      {
        type: 'improvement',
        title:
          'Settings > Parameters: quantity decimals on Pricing and Hedging lines (default 3, to the gram)',
        laimonadeId: '6b1c540d5e5afaafde3811a5',
      },
    ],
  },
  {
    version: '0.3.13',
    date: '2026-12-11',
    changes: [
      {
        type: 'improvement',
        title:
          'New and saved contract pages ask before you leave with unsaved changes (Stay / Leave without saving), and the browser warns before closing the tab',
        laimonadeId: null,
      },
    ],
  },
  {
    version: '0.3.12',
    date: '2026-12-11',
    changes: [
      {
        type: 'bug',
        title:
          'Metal pricing and hedging lines are on 100 % contained metal: no payable % or provisional % applied (355 mt Ni at 40 % gives 35.5 mt Co)',
        laimonadeId: '6b1c215e7686a105062faeb6',
      },
      {
        type: 'story',
        title:
          'Pricing lines in kg and USD/kg, prices to 5 decimals (Settings > Parameters), no Payable % column',
        laimonadeId: '6b1c2d95d3430d2d2f7df4f4',
      },
      {
        type: 'story',
        title:
          'Every payable metal has a provisional and a final pricing line; event QPs come from the best-estimate date and stay Not Yet Fixed until confirmed',
        laimonadeId: '6b1c2e3ed3430d2d2f7dfcee',
      },
      {
        type: 'story',
        title:
          'A delivery or title transfer date change rebuilds the hedging lines by itself, per delivery, with a change history; reversals only when the hedge is affected',
        laimonadeId: '6b1c2e51d3430d2d2f7dfd33',
      },
      {
        type: 'improvement',
        title: 'A saved contract and all its tabs look like a contract draft in review mode',
        laimonadeId: '6b1c1e067686a105062fa3ea',
      },
      {
        type: 'improvement',
        title: 'A new contract uses the same layout as a saved contract and a draft in review mode',
        laimonadeId: null,
      },
    ],
  },
  {
    version: '0.3.11',
    date: '2026-12-11',
    changes: [
      {
        type: 'story',
        title:
          'Document page: the button follows the draft (Copy instruction for Claude, Review contract, Review changes, Open contract), with "Read by Claude · HH:MM"',
        laimonadeId: '6b1c01c76be0f8c9ead6685b',
      },
    ],
  },
  {
    version: '0.3.10',
    date: '2026-12-10',
    changes: [
      {
        type: 'bug',
        title:
          'A selected Laimon source chip can be unselected again (click it again, Escape, or the \u00d7 of the Source panel)',
        laimonadeId: '6b1aca06bd70c4a9b9c817d2',
      },
      {
        type: 'bug',
        title: 'Long PDF file names and quotes wrap inside the Source panel',
        laimonadeId: '6b1aca08bd70c4a9b9c818c4',
      },
      {
        type: 'story',
        title:
          'Contract review: read-only lines with a pencil to edit, Item and quality condensed with container limits',
        laimonadeId: '6b1ad6b6bd70c4a9b9c8b6cf',
      },
      {
        type: 'story',
        title:
          'Contract review: metal pricing conditions as compact per-metal cards with the quotational period in words',
        laimonadeId: '6b1ad707bd70c4a9b9c8bf2a',
      },
      {
        type: 'story',
        title:
          'Contract review: charges, fixed costs and freight under Pricing conditions; the Charges and limits tab is gone',
        laimonadeId: '6b1ad8bebd70c4a9b9c8e39a',
      },
      {
        type: 'story',
        title: 'Contract review: the Header tab (was Details) as read-only cards',
        laimonadeId: '6b1ad8bfbd70c4a9b9c8e3d5',
      },
      {
        type: 'improvement',
        title: 'Dates are typed and shown as 08 Dec 2026 everywhere (three-letter month)',
        laimonadeId: '6b1ada42bd70c4a9b9c901b6',
      },
      {
        type: 'bug',
        title:
          'New document: a drop that holds no file says so, and the drop highlight works in Safari',
        laimonadeId: null,
      },
      {
        type: 'improvement',
        title: 'The Claude connector shows the Hedgile icon',
        laimonadeId: null,
      },
    ],
  },
  {
    version: '0.3.9',
    date: '2026-12-10',
    changes: [
      {
        type: 'story',
        title:
          'Purchase contract terms: our and their numbers, expected months, payment days, provisional and final pricing lines, QP months from an event',
        laimonadeId: '6b19c802de752e27cf7a427b',
      },
      {
        type: 'story',
        title:
          'Read a document again: every reading is kept and the old and new values are compared',
        laimonadeId: '6b19c803de752e27cf7a42a5',
      },
      {
        type: 'story',
        title:
          'Contractual analysis: min and max per element, moisture included, on the contract item',
        laimonadeId: '6b19c836de752e27cf7a43ca',
      },
      {
        type: 'story',
        title:
          'Exposure follows the quantity basis (wet, dry or contained metal) and shows the tolerance range',
        laimonadeId: '6b19c822de752e27cf7a4351',
      },
      {
        type: 'story',
        title:
          'Purchase contract draft: charges, pricing lines and contractual analysis read and confirmed',
        laimonadeId: '6b19c820de752e27cf7a431f',
      },
      {
        type: 'story',
        title:
          'Invoice charges per WMT, DMT or lb of payable metal, and the provisional % of the contract',
        laimonadeId: '6b19c823de752e27cf7a4388',
      },
      {
        type: 'story',
        title:
          'Reading rules: teach Hedgile how your team reads documents, and re-read with the current rules',
        laimonadeId: '6b19c803de752e27cf7a42ce',
      },
      {
        type: 'story',
        title:
          'Contract charges: choose whether each charge is deducted from or added to the price',
        laimonadeId: '6b1a416941340380da4a219c',
      },
      {
        type: 'bug',
        title:
          'A draft with its PDF attached shows View PDF and Replace PDF instead of Browse for a PDF',
        laimonadeId: '6b1a42e541340380da4a2a99',
      },
      {
        type: 'story',
        title:
          'A Laimon contract draft opens in the contract screen in review mode, with a source chip per field',
        laimonadeId: '6b1a49921812e43c895ce9fe',
      },
    ],
  },
  {
    version: '0.3.8',
    date: '2026-12-09',
    changes: [
      {
        type: 'story',
        title:
          'Home: setup checklist, work waiting for you, latest metal prices, hedging position, open contracts and recent activity',
        laimonadeId: '6b1983e8689a54028b5467b7',
      },
      {
        type: 'story',
        title: 'Metal price page: full-width cards and an Add price row that stays at the top',
        laimonadeId: '6b198582689a54028b54745b',
      },
      {
        type: 'story',
        title: 'The Hedgile logo in the menu goes back to the home page',
        laimonadeId: '6b198b14689a54028b54ace5',
      },
    ],
  },
  {
    version: '0.3.7',
    date: '2026-12-09',
    changes: [
      {
        type: 'improvement',
        title:
          'Home: a welcome by first name, Get started cards, and documents go to Process › Documents',
        laimonadeId: null,
      },
      {
        type: 'improvement',
        title:
          'Plant page laid out like the other master data records, with storage locations as cards',
        laimonadeId: null,
      },
    ],
  },
  {
    version: '0.3.6',
    date: '2026-12-09',
    changes: [
      {
        type: 'story',
        title: 'The main menu opens one top-level group at a time',
        laimonadeId: '6b187b110dcae151b28604fd',
      },
      {
        type: 'improvement',
        title:
          'Contract record page: contract terms as a segmented control, pinnable sections and a More menu',
        laimonadeId: '6b194f1e4964d44980172b96',
      },
      {
        type: 'improvement',
        title:
          'Contract record page: Details tab as in the design, three fields per row and dates as DD Mon YYYY',
        laimonadeId: '6b194f1f4964d44980172bcf',
      },
      {
        type: 'improvement',
        title:
          'Companies, materials, vendors and customers: cards you edit one at a time, with related plants and contracts',
        laimonadeId: '6b1950d94964d44980173e18',
      },
      {
        type: 'improvement',
        title:
          'Metal price page: month tiles, the add-price row in the table and hand-changed prices marked',
        laimonadeId: '6b1954b04964d4498017735d',
      },
      {
        type: 'improvement',
        title: 'One filter bar style: labels on top, every control 44 px',
        laimonadeId: '6b1953bd4964d4498017472e',
      },
      {
        type: 'bug',
        title: 'Recent changes lists a demo reset as "Demo data reset"',
        laimonadeId: '6b1947834964d4498016fa74',
      },
    ],
  },
  {
    version: '0.3.5',
    date: '2026-12-09',
    changes: [
      {
        type: 'story',
        title:
          'List page standard: New button, search, filters and the 10 most recent rows on call-offs, deliveries and the quality lists',
        laimonadeId: '6b191cd1bd58247ad3d9f779',
      },
      {
        type: 'story',
        title:
          'Record pages with tabs: contracts, materials, vendors, customers, companies and plants open full width',
        laimonadeId: '6b191cd3bd58247ad3d9f7b0',
      },
      {
        type: 'story',
        title: 'Settings sections in the main menu',
        laimonadeId: '6b191cd5bd58247ad3d9f80a',
      },
      {
        type: 'story',
        title: 'Compact Parameters page: one table, one Save changes',
        laimonadeId: '6b191cd4bd58247ad3d9f7dd',
      },
      {
        type: 'improvement',
        title: 'The menu opens one group at a time',
        laimonadeId: null,
      },
      {
        type: 'bug',
        title: 'The empty Invoices list now points to Process › Documents',
        laimonadeId: null,
      },
    ],
  },
  {
    version: '0.3.4',
    date: '2026-12-09',
    changes: [
      {
        type: 'story',
        title:
          'Purchasing › Invoices: list invoices and reconcile them against lots, analyses and the provisional invoice',
        laimonadeId: '6b183c2e0dcae151b2849cf5',
      },
      {
        type: 'improvement',
        title: 'The first entry under Process is now called Documents',
        laimonadeId: '6b191798bd58247ad3d9885f',
      },
    ],
  },
  {
    version: '0.3.3',
    date: '2026-12-08',
    changes: [
      {
        type: 'story',
        title: 'Settings › Access: invite people by email so they can sign in with LaimonID',
        laimonadeId: '6b1869e40dcae151b285a648',
      },
      {
        type: 'improvement',
        title:
          'Process Documents is the first entry under Process, where a PDF is handed to Claude',
        laimonadeId: null,
      },
    ],
  },
  {
    version: '0.3.2',
    date: '2026-12-08',
    changes: [
      {
        type: 'story',
        title: 'Confirm contract, invoice and certificate drafts on the draft page',
        laimonadeId: '6b185d370dcae151b285527c',
      },
      {
        type: 'story',
        title: 'Lots screens: a list with filters and a separate create and edit page',
        laimonadeId: '6b183dab0dcae151b284a804',
      },
      {
        type: 'story',
        title: 'Give Claude a PDF through the Hedgile connector to have it read into a draft',
        laimonadeId: '6b182ff20dcae151b2843ac9',
      },
      {
        type: 'bug',
        title: 'Without a Laimon key, the Laimon panel points to the Claude page',
        laimonadeId: '6b182f780dcae151b284354b',
      },
      {
        type: 'bug',
        title: 'Certificates of Analysis: the breadcrumb names the page correctly',
        laimonadeId: '6b182f740dcae151b2843462',
      },
      {
        type: 'bug',
        title: 'Certificates of Analysis: an empty list says so',
        laimonadeId: '6b182f750dcae151b2843491',
      },
      {
        type: 'bug',
        title: 'Certificates of Analysis: the New certificate form opens only when asked',
        laimonadeId: '6b182f760dcae151b28434bc',
      },
      {
        type: 'bug',
        title: 'Certificates of Analysis: the Issuer field comes first',
        laimonadeId: '6b182f770dcae151b28434f6',
      },
      {
        type: 'bug',
        title: 'Certificates of Analysis: dropdowns are the same size as the other fields',
        laimonadeId: '6b182f7e0dcae151b2843620',
      },
    ],
  },
  {
    version: '0.3.1',
    date: '2026-12-08',
    changes: [
      {
        type: 'bug',
        title: 'The sidebar and the sign-in page show the Hedgile logo from the mock-ups',
        laimonadeId: null,
      },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-08',
    changes: [
      {
        type: 'story',
        title: 'Settings › Access: people of the organisation, how they got in, role and last seen',
        laimonadeId: '6b0ea2cb06aacaf7bc54bf96',
      },
      {
        type: 'story',
        title: 'Reset demo data from Settings, covering every table',
        laimonadeId: '6b17ceb0ea369dc01ae8091f',
      },
      {
        type: 'story',
        title: 'Redesign Settings › Books metal picker with two-step activation',
        laimonadeId: '6b17e0cf9c9ef5ec3b68da5a',
      },
      {
        type: 'story',
        title: 'Redesign Master data › Companies: full-width company card with grouped fields',
        laimonadeId: '6b17dedd9c9ef5ec3b68c3d2',
      },
      {
        type: 'story',
        title: 'Editable unit conversions and rounding rules in Settings › Units of measure',
        laimonadeId: '6b17d118ea369dc01ae8279e',
      },
      {
        type: 'story',
        title: 'Redesign Settings › Calendars: one card per source, day toggles that save at once',
        laimonadeId: '6b17d042ea369dc01ae81bf2',
      },
      {
        type: 'story',
        title: 'Redesign Settings › Connections: flows grouped by direction',
        laimonadeId: '6b17d042ea369dc01ae81bc1',
      },
      {
        type: 'story',
        title: 'Redesign Settings › Quality stages: order, active and locked apart',
        laimonadeId: '6b17ceb1ea369dc01ae80952',
      },
      {
        type: 'story',
        title: 'Settings › Recent changes: append-only log of role and access changes',
        laimonadeId: '6b0ea2ea06aacaf7bc54c353',
      },
      {
        type: 'story',
        title: 'Price upload keeps matching manual entries',
        laimonadeId: '6b040539f38870d4dc2519ab',
      },
      {
        type: 'story',
        title: 'Promote, demote, disable and re-enable people, with lock-out guards',
        laimonadeId: '6b0ea2f706aacaf7bc54c3e5',
      },
      {
        type: 'story',
        title: 'Contract overview page with all related objects',
        laimonadeId: '6af886b09e448d3923ba76ae',
      },
      {
        type: 'story',
        title: "Check each lot's analysis against the contract quality limits",
        laimonadeId: '6af888739e448d3923ba7de0',
      },
      {
        type: 'story',
        title: 'Show the strategic inventory build-up in the Metal Report',
        laimonadeId: '6af8887a9e448d3923ba7fe7',
      },
      {
        type: 'story',
        title: 'Laimon drafts the auditor memo for the strategic inventory increase',
        laimonadeId: '6af888799e448d3923ba7fb4',
      },
      {
        type: 'story',
        title: 'Select lots, confirm with totals and auditor notice, book the build-up',
        laimonadeId: '6af888799e448d3923ba7f8d',
      },
      {
        type: 'story',
        title: 'List eligible lots for the strategic inventory, cheapest first',
        laimonadeId: '6af888789e448d3923ba7f66',
      },
      {
        type: 'story',
        title: 'Run the valuation straight after entering a price',
        laimonadeId: '6af888719e448d3923ba7ce8',
      },
      {
        type: 'story',
        title: 'Show which hedging lines changed between two runs',
        laimonadeId: '6af888719e448d3923ba7d0f',
      },
      {
        type: 'story',
        title: 'Reconcile the Metal Report with the Excel model at 05/05/2019',
        laimonadeId: '6af886ab9e448d3923ba746c',
      },
      {
        type: 'story',
        title: 'Drill down from the Metal Report to the lines behind it',
        laimonadeId: '6af886ab9e448d3923ba7445',
      },
      {
        type: 'story',
        title: 'Metal Report graph per metal',
        laimonadeId: '6af886aa9e448d3923ba741e',
      },
      {
        type: 'story',
        title: 'Metal Report table per metal',
        laimonadeId: '6af886a99e448d3923ba73ea',
      },
      {
        type: 'story',
        title: 'Asynchronous valuation run on any date, saved as a simulation',
        laimonadeId: '6af886a99e448d3923ba73aa',
      },
      {
        type: 'story',
        title: 'Pricing and hedging line tables on the contract and under Hedging',
        laimonadeId: '6af886a89e448d3923ba735c',
      },
      {
        type: 'story',
        title: 'Three-way match of the final invoice with tolerances',
        laimonadeId: '6af888759e448d3923ba7e65',
      },
      {
        type: 'story',
        title: 'Three-way match: contract vs delivery vs invoice',
        laimonadeId: '6af888709e448d3923ba7c9a',
      },
      {
        type: 'story',
        title: 'Laimon flags product or metal deviations above ±10%',
        laimonadeId: '6af8886e9e448d3923ba7c19',
      },
      {
        type: 'story',
        title: 'Tie final invoice GLN-FI-2019-0187 to the provisional invoice it settles',
        laimonadeId: '6af888849e448d3923ba806e',
      },
      {
        type: 'story',
        title: 'Link certificates to the delivery, asking when unsure',
        laimonadeId: '6af888739e448d3923ba7db9',
      },
      {
        type: 'story',
        title: 'Assisted linking of documents to contract, delivery and invoice',
        laimonadeId: '6af8886f9e448d3923ba7c69',
      },
      {
        type: 'story',
        title: 'Attachments on contracts, deliveries, analyses and invoices',
        laimonadeId: '6af886af9e448d3923ba767d',
      },
      {
        type: 'story',
        title: 'Generate Metal Pricing Lines from contract items',
        laimonadeId: '6af886a49e448d3923ba7259',
      },
      {
        type: 'story',
        title: 'Engine tests against the Excel quote table',
        laimonadeId: '6af886a89e448d3923ba7383',
      },
      {
        type: 'story',
        title: 'Flag and highlight backtrading lines',
        laimonadeId: '6af886a79e448d3923ba732b',
      },
      {
        type: 'story',
        title: 'Freeze KNOWN lines: reversal plus new line on change',
        laimonadeId: '6af886a79e448d3923ba7303',
      },
      {
        type: 'story',
        title: 'Known and last-known prices on hedging lines',
        laimonadeId: '6af886a59e448d3923ba72a9',
      },
      {
        type: 'story',
        title: 'Split pricing lines into hedging lines per quote day',
        laimonadeId: '6af886a49e448d3923ba727f',
      },
      {
        type: 'story',
        title: 'QP rules: first ten business days, M+1, fixed month and spot',
        laimonadeId: '6af886a69e448d3923ba72db',
      },
      {
        type: 'story',
        title: 'Contracts with items and pricing conditions',
        laimonadeId: '6af886ad9e448d3923ba7577',
      },
      {
        type: 'story',
        title: 'Generate the Hedgile-branded sales contract PDF and save',
        laimonadeId: '6af888779e448d3923ba7f0e',
      },
      {
        type: 'story',
        title: 'Draft the sales contract from the Hedgile template and let the user edit it',
        laimonadeId: '6af888779e448d3923ba7ee7',
      },
      {
        type: 'story',
        title: 'Capture the sales contract essentials in chat with Laimon',
        laimonadeId: '6af888769e448d3923ba7ec0',
      },
      {
        type: 'story',
        title: 'Provisional and final invoices stored against contract and delivery',
        laimonadeId: '6af886ae9e448d3923ba7656',
      },
      {
        type: 'story',
        title: 'Inspection lots, analyses per stage and certificates',
        laimonadeId: '6af886ae9e448d3923ba761a',
      },
      {
        type: 'story',
        title: 'Call-offs, deliveries and lots with weights',
        laimonadeId: '6af886ad9e448d3923ba75c0',
      },
      {
        type: 'story',
        title: "Match a document's partner to master data, or propose creating it",
        laimonadeId: '6af8886a9e448d3923ba7b68',
      },
      {
        type: 'story',
        title: 'Extraction tested on all five hackathon specimen PDFs',
        laimonadeId: '6b04053cf38870d4dc251a2e',
      },
      {
        type: 'story',
        title: 'Upload and download prices per metal or all; seed to 31/12/2018',
        laimonadeId: '6af886a39e448d3923ba720c',
      },
      {
        type: 'story',
        title: 'Manual entry of the next price by calendar date',
        laimonadeId: '6af886a39e448d3923ba71e5',
      },
      {
        type: 'story',
        title: 'Metal reference page: price chart, coloured price table, source and timestamp',
        laimonadeId: '6af886a29e448d3923ba71bd',
      },
      {
        type: 'story',
        title: 'Vendors and customers from the contract specimens',
        laimonadeId: '6af8866d9e448d3923ba712f',
      },
      {
        type: 'story',
        title: 'Material M-0001 with typical analysis and replenishment fields',
        laimonadeId: '6af8866c9e448d3923ba7108',
      },
      {
        type: 'story',
        title: 'Plants and storage locations per company',
        laimonadeId: '6af8866c9e448d3923ba70e1',
      },
      {
        type: 'story',
        title: "Align the app's colours and branding with hedgile.com",
        laimonadeId: '6b17c787ea369dc01ae77fbd',
      },
      {
        type: 'story',
        title: 'Books: active metals with periods, base UoM and base currency',
        laimonadeId: '6af886689e448d3923ba6f84',
      },
      {
        type: 'story',
        title: 'UoM conversions and rounding rules',
        laimonadeId: '6af8866a9e448d3923ba7047',
      },
      {
        type: 'story',
        title: 'Three-way-match tolerance as an adjustable setting (default 5%)',
        laimonadeId: '6af89a649e448d3923babf87',
      },
      {
        type: 'story',
        title: 'Laimon flags price outliers',
        laimonadeId: '6af886a39e448d3923ba7235',
      },
      {
        type: 'story',
        title: 'Visual data architecture page',
        laimonadeId: '6af886ad9e448d3923ba753d',
      },
      {
        type: 'story',
        title: 'Variance waterfall per contract with selectable start and end events',
        laimonadeId: '6af886ac9e448d3923ba7505',
      },
      {
        type: 'story',
        title: 'Value snapshots per event with change attribution',
        laimonadeId: '6af886ac9e448d3923ba74cb',
      },
      {
        type: 'story',
        title:
          'Move Hedgile to the Laimonade template stack: Hono API, React SPA, Neon Postgres, LaimonID sign-in',
        laimonadeId: '6b16dcfb21441a1632db98d7',
      },
      {
        type: 'story',
        title: 'Re-run KNOWN lines for a chosen scope',
        laimonadeId: '6af886a99e448d3923ba73d2',
      },
      {
        type: 'story',
        title: 'MCP server at /mcp with LaimonID OAuth, acting as the signed-in user',
        laimonadeId: '6b0ea2ca06aacaf7bc54bf5d',
      },
      {
        type: 'story',
        title:
          'Claude read tools: settings, master data, prices, process objects and the Metal Report',
        laimonadeId: '6b0ea2e706aacaf7bc54c2b6',
      },
      {
        type: 'story',
        title: "Claude write tools that act under the user's own name and role",
        laimonadeId: '6b0ea2e806aacaf7bc54c2e6',
      },
      {
        type: 'story',
        title: 'Claude page and get_help tool, fed from one help source',
        laimonadeId: '6b0ea2e806aacaf7bc54c316',
      },
      {
        type: 'story',
        title:
          'Settings › Integrations: connector, LaimonID, storage and email status without secrets',
        laimonadeId: '6b0ea2ec06aacaf7bc54c385',
      },
      {
        type: 'story',
        title: "Guided tours in the '?' menu, starting with Connect Claude",
        laimonadeId: '6b0ea2ec06aacaf7bc54c3b4',
      },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-11-21',
    changes: [
      {
        type: 'improvement',
        title: 'Email and password sign-in instead of LaimonID',
        laimonadeId: null,
      },
      {
        type: 'story',
        title: 'System date and posting date on every transaction',
        laimonadeId: '6af886669e448d3923ba6f10',
      },
      {
        type: 'story',
        title: 'Provenance behind every value: trigger, source, who and when',
        laimonadeId: '6af886679e448d3923ba6f38',
      },
      {
        type: 'story',
        title: 'Version list with changes against the previous release',
        laimonadeId: '6af886679e448d3923ba6f5f',
      },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-11-21',
    changes: [
      { type: 'story', title: 'Set up the project', laimonadeId: '6b018991a3c74ae9c3f68e0d' },
      {
        type: 'story',
        title: 'Multi-tenant organisations with LaimonID sign-in',
        laimonadeId: '6af886649e448d3923ba6e3b',
      },
      {
        type: 'story',
        title: "Navigation menu in the spec's order, with locked entries",
        laimonadeId: '6af886659e448d3923ba6e61',
      },
      {
        type: 'story',
        title: 'Shared UI kit: type-ahead dropdowns, cards, locks and row highlights',
        laimonadeId: '6af886659e448d3923ba6e8b',
      },
      {
        type: 'story',
        title: 'Deploy pipeline with previews and a demo-data reset',
        laimonadeId: '6af886659e448d3923ba6eb2',
      },
      {
        type: 'story',
        title: 'Laimon panel: chat and document reading with user confirmation',
        laimonadeId: '6af886669e448d3923ba6ee8',
      },
    ],
  },
];
