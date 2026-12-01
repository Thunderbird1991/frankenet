/** Prompt and placeholder text. Floors import these, they never inline prompt strings. */
export const PROMPTS = Object.freeze({
  rewireHeart: 'Rewire the heart',
  cryptDoorLocked: 'The door is sealed',
  finaleDoorLocked: 'The way is sealed',
  openGrimoire: 'Open the Grimoire',
  pullLever: 'Pull the lever',
  grimoireLocked: 'The book will not open yet',
  leverLocked: 'Choose why the route is cursed first',
  tarotPower: 'The Power Cut',
  tarotFirewall: 'The Firewall',
  tarotBgp: 'The Broken Route',
  sideTable: 'Choose a Tarot card',
} as const);

export const UI = Object.freeze({
  interactKeyLabel: 'E',
  clickToEnter: 'Click to enter',
  clickToLook: 'Click to look around',
  webglRequired: 'WebGL is required to run FRANKENET. Please enable it or try another browser.',
} as const);
