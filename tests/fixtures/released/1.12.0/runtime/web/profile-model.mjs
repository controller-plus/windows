export const MODES = Object.freeze([
  ['gamepad', 'Game controller'], ['keys', 'Keys and mouse'], ['trackpad', 'Trackpad'], ['keyboard', 'Keyboard'], ['deck', 'Button deck'],
]);
export const PAD_NAMES = ['A', 'B', 'X', 'Y', 'L', 'R', 'L2', 'R2', 'Select', 'Start', 'L3', 'R3', '↑', '↓', '←', '→'];
export const TYPES = { xbox: ['A', 'B', 'X', 'Y'], playstation: ['×', '○', '□', '△'], nintendo: ['B', 'A', 'Y', 'X'] };
export const SHAPES = [['gamepad', 'Gamepad'], ['wheel', 'Wheel'], ['flight', 'Flight stick'], ['remote', 'Motion remote']];
export const identity = () => Array.from({length: 16}, (_, i) => i);
export function padConfig(type = 'xbox') {
  const buttons = identity();
  if (type === 'nintendo') buttons.splice(0, 4, 1, 0, 3, 2);
  return {type, shape: 'gamepad', buttons, sticks: [{deadzone: 0, invertY: false}, {deadzone: 0, invertY: false}], swapSticks: false, triggerFeel:'linear'};
}
export const PROFILE_BUILT_INS = Object.freeze([
  ...[['xbox','Xbox'],['playstation','PlayStation'],['nintendo','Nintendo']].map(([type,name]) => ({id: 'pad-'+type, name, mode: 'gamepad', base: 'pad-'+type, builtin: true, config: padConfig(type)})),
  {id: 'pointer', name: 'System trackpad', mode: 'trackpad', base: 'pointer', builtin: true, config: {speed: 1}},
  {id: 'typing', name: 'Phone language', mode: 'keyboard', base: 'typing', builtin: true, config: {language: 'auto'}},
]);
export function validateProfile(p) {
  if (!p || !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(p.id) || typeof p.name !== 'string' || p.name.trim() !== p.name || !p.name.length || p.name.length > 40 || /[\p{C}\p{Zl}\p{Zp}]/u.test(p.name)) throw Error('Use a name with 1 to 40 characters.');
  const base = PROFILE_BUILT_INS.find(b => b.id === p.base && b.mode === p.mode), c = p.config;
  if (!base || !c || typeof c !== 'object') throw Error('Choose a profile for this mode.');
  let config;
  if (p.mode === 'gamepad') {
    if (!Object.hasOwn(TYPES,c.type) || !SHAPES.some(([id]) => id === c.shape) || !Array.isArray(c.buttons) || c.buttons.length !== 16 || c.buttons.some(v => !Number.isInteger(v) || v < -1 || v > 15) || !Array.isArray(c.sticks) || c.sticks.length !== 2 || c.sticks.some(s => !s || !Number.isFinite(s.deadzone) || s.deadzone < 0 || s.deadzone > .4 || typeof s.invertY !== 'boolean') || typeof c.swapSticks !== 'boolean') throw Error('Choose a gamepad button or Nothing for each control.');
    if(c.triggerFeel && !['linear','soft','firm'].includes(c.triggerFeel))throw Error('Choose a trigger feel.');
    config = {type:c.type,shape:c.shape,buttons:[...c.buttons],sticks:c.sticks.map(s=>({deadzone:s.deadzone,invertY:s.invertY})),swapSticks:c.swapSticks,triggerFeel:c.triggerFeel||'linear'};
  } else if (p.mode === 'trackpad') {
    if (!Number.isFinite(c.speed) || c.speed < .25 || c.speed > 3) throw Error('Choose a pointer speed from 0.25 to 3.');
    config = {speed:c.speed};
  } else {
    if (typeof c.language !== 'string' || !/^(auto|[a-z]{2,3}(?:-[A-Z]{2})?)$/.test(c.language)) throw Error('Choose a keyboard language.');
    config = {language:c.language};
  }
  return {id:p.id,name:p.name,mode:p.mode,base:p.base,config};
}
export function gamepadOutput(config, input) {
  const axes = input.axes.map((x,i) => {
    const s = config.sticks[Math.floor(i/2)], a = Math.abs(x);
    return (a <= s.deadzone ? 0 : Math.sign(x)*(a-s.deadzone)/(1-s.deadzone)) * (i%2 && s.invertY ? -1 : 1);
  });
  if (config.swapSticks) axes.push(...axes.splice(0,2));
  const buttons = Array(16).fill(0);
  config.buttons.forEach((target,i) => { if (target >= 0) buttons[target] = Math.max(buttons[target],input.buttons[i] || 0); });
  for(const i of [6,7])buttons[i]=Math.pow(buttons[i],config.triggerFeel==='soft'?.65:config.triggerFeel==='firm'?1.6:1);
  return {axes,buttons};
}
export function phonePadLabels(config, physicalMap=identity()) {
  // Current phone renderers accept letters only. Symbols stay in the desktop editor.
  return Object.fromEntries(['face.south','face.east','face.west','face.north'].map((face,i) => [face, PAD_NAMES[config.buttons[physicalMap.indexOf(i)]]?.replace(/[↑↓←→]/g,'') || 'OFF']));
}
