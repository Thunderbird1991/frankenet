/** Every Doctor line, fallback, HUD text, prompt and label of the Finale. Edit text here, not in the components. */
import { BADGE } from '../../ui/strings';
import type { DoctorLine } from './format';

const line = (
  id: string,
  template: string,
  tokens: DoctorLine['tokens'],
  fallback: string = template,
): DoctorLine => Object.freeze({ id, template, tokens: Object.freeze({ ...tokens }), fallback });

const FINALE_TEXT_BEACON_TAG = 'RIPE test beacon';

export const DOCTOR_LINES = Object.freeze({
  calmExplain: line(
    'calm.explain',
    'Networks tell each other which addresses they own. That is BGP. It runs on trust. And trust, my friend, can be possessed.',
    {},
  ),
  calmRate: line(
    'calm.rate',
    'Listen to it breathe. Every breath is a real routing update. The RIPE rrc00 collector sees {updatesPerMin} a minute right now.',
    { updatesPerMin: 'int' },
    'Listen to it breathe. Tonight these breaths are a recorded sample of real routing updates, not the live feed.',
  ),
  possessionAnnounce: line(
    'possession.announce',
    'There! {announcedAsn} claims {announcedPrefix}. The seal says otherwise.',
    { announcedAsn: 'asn', announcedPrefix: 'prefix' },
    'There! Someone claims an address that the seal does not allow. The seal says otherwise.',
  ),
  possessionCached: line(
    'possession.cached',
    'This announcement comes from a recorded capture, taken {capturedAt}.',
    { capturedAt: 'text' },
    'This announcement comes from a recorded capture.',
  ),
  possessionBeacon: line(
    'possession.beacon',
    'This patient is a RIPE NCC RPKI test beacon. {announcedAsn} announces {announcedPrefix} on purpose, from an unauthorized origin ASN, so the route is Invalid by design. Nothing is broken.',
    { announcedAsn: 'asn', announcedPrefix: 'prefix' },
    'This patient is a RIPE NCC RPKI test beacon, a deliberately Invalid announcement from an unauthorized origin ASN. Nothing is broken.',
  ),
  grimoireOpen: line(
    'grimoire.open',
    'The Holy Seal is a ROA, signed by the true owner at their registry. It names who may announce these addresses, and how specific they may be.',
    {},
  ),
  wrongTry: line('wrong.try', "No! You've cut the wrong strap. Read the seal again.", {}),
  hintWrongOrigin: line(
    'hint.wrongOrigin',
    'Compare the names. The seal blesses {roaAsn}. Who is speaking now?',
    { roaAsn: 'asn' },
    'Compare the names. Who does the seal bless, and who is speaking now?',
  ),
  hintTooSpecific: line(
    'hint.tooSpecific',
    'The seal allows nothing longer than /{maxLength}. This announcement is /{announcedLength}.',
    { maxLength: 'int', announcedLength: 'int' },
    'Compare the lengths. The seal allows only so much detail, and this announcement is longer.',
  ),
  exorcismCorrect: line(
    'exorcism.correct',
    'Rejected! Any router that checks the seals will now refuse this route. That is Route Origin Validation. That is the exorcism.',
    {},
  ),
  exorcismStillInvalid: line(
    'exorcism.stillInvalid',
    'The announcement itself is still Invalid (Cursed): {causeWords}. The prefix holder creates the seal, the ROA, at the registry portal. Routers do the checking.',
    { causeWords: 'text' },
    'The announcement itself has not changed. The prefix holder creates the seal at the registry portal. Routers do the checking.',
  ),
  badSpreads: line(
    'bad.spreads',
    'It spreads. Every router that trusts it, believes it. Without seals, lies travel at the speed of light.',
    {},
  ),
  endingSleep: line('ending.sleep', 'It sleeps. For now.', {}),
  endingDawn: line(
    'ending.dawn',
    'Somewhere out there, a real network is still announcing what it should not. Tonight, you learned how to stop it.',
    {},
  ),
  endingCamera: line(
    'ending.camera',
    'The internet is never finished. It is stitched together, every day, by people like you.',
    {},
  ),
  endingAutopsy: line('ending.autopsy', 'Now... shall we examine your network?', {}),
  unavailableLine: line(
    'unavailable.line',
    'I could not load a real announcement to show you tonight. I will not invent one.',
    {},
  ),
});

export type DoctorLineKey = keyof typeof DOCTOR_LINES;

export const FINALE_TEXT = Object.freeze({
  /** Plain-words reasons an announcement is Invalid (RFC 6811). */
  cause: Object.freeze({
    unauthorizedOrigin: 'unauthorized origin ASN',
    maxLength: 'maxLength violation',
    notReported: 'cause not reported',
  }),
  hud: Object.freeze({
    alertPrefix: 'RPKI STATE: INVALID (CURSED)',
    /** The suffix names the RIPE RPKI test beacon, so a deliberate test announcement is never read as a real hijack. */
    beaconTag: FINALE_TEXT_BEACON_TAG,
    alertCause: (cause: string, beacon = false): string =>
      `RPKI STATE: INVALID (CURSED) - ${cause}${beacon ? ` · ${FINALE_TEXT_BEACON_TAG}` : ''}`,
    cachedTag: BADGE.cached,
    /** Top-right badge text while the data is live. */
    liveBadge: 'LIVE · RIS Live',
    result: 'ROUTE REJECTED BY ROV',
    holdBar: 'Hold to pull the lever',
    skip: 'SKIP',
    strapWhole: 'Strap intact',
    strapBroken: 'Strap cut',
  }),
  grimoire: Object.freeze({
    title: 'The Grimoire',
    sealsLabel: 'Choose the cause',
    roaTitle: 'The Holy Seal (ROA)',
    possessionTitle: 'The Possession (announcement)',
    originLabel: 'Origin ASN',
    prefixLabel: 'Prefix',
    lengthLabel: 'Length',
    maxLengthLabel: 'Max length',
    roaNotReported: 'ROA not reported',
    more: (n: number): string => `and ${n} more`,
    correctAnswer: 'Correct answer',
    sealWrongOrigin: 'Wrong Origin',
    sealTooSpecific: 'Too Specific',
    footer: 'The prefix holder creates a ROA at the registry portal. Routers perform Route Origin Validation.',
    beaconNote:
      'This possession is a RIPE NCC RPKI test beacon: a deliberately Invalid announcement (unauthorized origin ASN), published on purpose for testing.',
  }),
  dawn: Object.freeze({
    tickerLabel: 'Real routing updates seen tonight',
    announced: 'announced',
    withdrawn: 'withdrawn',
  }),
  badEnding: Object.freeze({
    retry: 'TRY THE FINALE AGAIN',
    title: 'TITLE',
    mapLabel: 'A map of the world going dark as the possession spreads',
  }),
  unavailable: Object.freeze({
    panel: 'No real Invalid announcement is available right now',
    retry: 'TRY AGAIN',
    title: 'TITLE',
  }),
  autopsy: Object.freeze({
    heading: 'Autopsy report',
    time: 'Time',
    mistakes: 'Mistakes',
    rank: 'Rank',
    ranks: Object.freeze({
      Intern: 'Intern',
      Resident: 'Resident',
      Surgeon: 'Surgeon',
      Exorcist: 'Exorcist',
    }),
    realData: "Tonight's real data",
    notRecorded: 'not recorded yet',
    notRanked: 'Judge Tour, not ranked',
    noSources: 'no data sources were used',
    checkNetwork: 'CHECK YOUR OWN NETWORK',
    title: 'TITLE',
    prologue: 'Prologue',
    floor1: 'Floor 1',
    floor2: 'Floor 2',
    finale: 'Finale',
    source: 'Source',
    mode: 'Mode',
    captured: 'Captured',
    bundledNote: 'The possession came from a recorded capture.',
  }),
});

/** Screen reader text for each phase, written to the aria-live region. */
export const PHASE_ANNOUNCEMENTS = Object.freeze({
  calm: 'The Doctor watches the live routing feed.',
  possession: 'A possessed route has appeared. Read the seal in the Grimoire.',
  exorcised: 'The route is rejected. The exorcism is complete.',
  ending: 'Dawn breaks over the manor.',
  'bad-ending': 'The possession spreads. The lights go out.',
  unavailable: 'No real possessed route could be loaded.',
  autopsy: 'The Autopsy report is ready.',
});
