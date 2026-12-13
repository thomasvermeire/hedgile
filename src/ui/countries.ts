/** Countries as people read them: "Hong Kong (HK)", never the bare code. Browser-safe, no data files. */

const CODES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(
    ' '
  );

/** Names that differ between Intl versions; fixed so the screen reads the same everywhere. */
const NAMES: Record<string, string> = {
  HK: 'Hong Kong',
  MO: 'Macao',
  TW: 'Taiwan',
  GB: 'United Kingdom',
  US: 'United States',
  KR: 'South Korea',
  KP: 'North Korea',
  RU: 'Russia',
  CD: 'Congo (Democratic Republic)',
  CG: 'Congo',
  PS: 'Palestine',
  VN: 'Vietnam',
  TR: 'Turkey',
  CZ: 'Czechia',
};

let displayNames: Intl.DisplayNames | null | undefined;

function intlName(code: string): string | undefined {
  if (displayNames === undefined) {
    try {
      displayNames = new Intl.DisplayNames(['en'], { type: 'region' });
    } catch {
      displayNames = null;
    }
  }
  try {
    const name = displayNames?.of(code);
    return name && name !== code ? name : undefined;
  } catch {
    return undefined;
  }
}

/** True for an ISO 3166 alpha-2 code in the list (any case). */
export function isCountryCode(code: string | null | undefined): boolean {
  return CODES.includes((code ?? '').trim().toUpperCase());
}

/**
 * The ISO code of a country as printed: a code ("NC"), "New Caledonia", or "New Caledonia (NC)".
 * Empty when it is none of the list (the person then chooses).
 */
export function countryCodeOf(printed: string | null | undefined): string {
  const t = (printed ?? '').trim();
  if (!t) return '';
  const inBrackets = /\(([A-Za-z]{2})\)\s*$/.exec(t)?.[1]?.toUpperCase();
  if (inBrackets && isCountryCode(inBrackets)) return inBrackets;
  if (isCountryCode(t) && t.length === 2) return t.toUpperCase();
  const name = t.toLowerCase();
  return (
    CODES.find(
      (c) =>
        countryLabel(c)
          .toLowerCase()
          .replace(/ \([a-z]{2}\)$/, '') === name
    ) ?? ''
  );
}

/** "Hong Kong (HK)" for "HK"; an unknown code is shown as it is. */
export function countryLabel(code: string | null | undefined): string {
  const c = (code ?? '').trim().toUpperCase();
  if (!c) return '';
  const name = NAMES[c] ?? intlName(c);
  return name ? `${name} (${c})` : c;
}

/** The select options: every country by name, plus `current` when it is not in the list. */
export function countryOptions(current?: string | null): { value: string; label: string }[] {
  const extra = current && !CODES.includes(current.toUpperCase()) ? [current.toUpperCase()] : [];
  return [...CODES, ...extra]
    .map((value) => ({ value, label: countryLabel(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
