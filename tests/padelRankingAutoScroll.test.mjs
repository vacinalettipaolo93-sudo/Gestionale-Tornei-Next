import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const temporary = mkdtempSync(path.join(os.tmpdir(), 'padel-ranking-scroll-'));
after(() => rmSync(temporary, { recursive: true }));
await build({
  entryPoints: ['components/PadelIndividualRankingView.tsx'],
  outdir: temporary, bundle: true, platform: 'node', format: 'esm', outExtension: { '.js': '.mjs' },
  plugins: [{
    name: 'scroll-harness',
    setup(plugin) {
      plugin.onResolve({ filter: /^react$/ }, () => ({ path: 'react', namespace: 'stub' }));
      plugin.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({ path: 'jsx', namespace: 'stub' }));
      plugin.onResolve({ filter: /\/useSectionScroll$/ }, () => ({ path: 'section', namespace: 'stub' }));
      plugin.onResolve({ filter: /\/useTournamentAvailability$/ }, () => ({ path: 'availability', namespace: 'stub' }));
      plugin.onResolve({ filter: /\/services\/eventDataService$/ }, () => ({ path: 'service', namespace: 'stub' }));
      plugin.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({
        contents: args.path === 'section'
          ? 'export const useSectionScroll = () => ({ current: null });'
          : args.path === 'availability'
            ? 'export const useTournamentAvailability = () => ({ loading: false, error: null, slotPreferences: [], dateUnavailabilities: [], venuePreferences: [] });'
            : args.path === 'service'
              ? 'export async function saveEventChanges() { throw new Error("Unexpected save"); }'
              : args.path === 'jsx'
                ? 'export const jsx = (type, props, key) => ({ type, props: { ...props, key } }); export const jsxs = jsx; export const Fragment = "fragment";'
          : `
            export const useState = initial => globalThis.__padelScroll.useState(initial);
            export const useRef = initial => globalThis.__padelScroll.useRef(initial);
            export const useEffect = (effect, deps) => globalThis.__padelScroll.useEffect(effect, deps);
            export const useLayoutEffect = useEffect;
            export const useMemo = fn => fn();
            export const useId = () => 'test-id';
            export default { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) };
          `,
      }));
    },
  }],
});
const { default: PadelView } = await import(pathToFileURL(path.join(temporary, 'PadelIndividualRankingView.mjs')).href);
const players = [
  { id: 'a', name: 'Alfa', status: 'confirmed', avatar: '', phone: '' },
  { id: 'b', name: 'Beta', status: 'confirmed', avatar: '', phone: '' },
];
const data = { slots: [], matches: [], participantIds: ['a', 'b'] };

function elements(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(elements);
  return [tree, ...elements(tree.props?.children)];
}

function harness(viewport = 'mobile') {
  const states = [], refs = [], effects = [], queue = new Map(), scrolls = [];
  const oldWindow = globalThis.window;
  let stateIndex = 0, refIndex = 0, effectIndex = 0, nextFrame = 0;
  const ui = {
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    },
    useRef(initial) { return refs[refIndex++] ??= { current: initial }; },
    useEffect(effect, deps) {
      const index = effectIndex++, previous = effects[index];
      if (previous && deps.every((value, i) => Object.is(value, previous.deps[i]))) return;
      previous?.cleanup?.();
      effects[index] = { deps, run: effect };
    },
    render(overrides = {}) {
      globalThis.__padelScroll = ui;
      globalThis.window = {
        requestAnimationFrame: callback => { const id = ++nextFrame; queue.set(id, callback); return id; },
        cancelAnimationFrame: id => queue.delete(id),
      };
      stateIndex = refIndex = effectIndex = 0;
      const tree = PadelView({
        players, rankingData: data, isOrganizer: false, loggedInPlayerId: 'b',
        onSaveRankingData: async () => {}, onPlayerContact() {}, ...overrides,
      });
      for (const element of elements(tree)) {
        if ((element.type === 'article' || element.type === 'tr') && element.props.ref) {
          const layout = element.type === 'article' ? 'mobile' : 'desktop';
          element.props.ref.current = {
            isConnected: true,
            getClientRects: () => layout === viewport ? [{}] : [],
            scrollIntoView: options => scrolls.push({ layout, options, style: element.props.style }),
          };
        }
      }
      effects.forEach(effect => {
        if (effect.run) { effect.cleanup = effect.run(); delete effect.run; }
      });
      return tree;
    },
    frame() { const pending = [...queue.values()]; queue.clear(); pending.forEach(callback => callback()); },
    scrolls,
    close() {
      effects.forEach(effect => effect.cleanup?.());
      globalThis.window = oldWindow;
      delete globalThis.__padelScroll;
    },
  };
  return ui;
}

test('opening Padel ranking scrolls to the logged-in player once on each layout', () => {
  for (const layout of ['mobile', 'desktop']) {
    const ui = harness(layout);
    try {
      const tree = ui.render();
      const currentRows = elements(tree).filter(element => (element.type === 'article' || element.type === 'tr') && element.props.ref);
      assert.deepEqual(currentRows.map(row => row.props.key), ['b', 'b']);
      ui.frame();
      assert.deepEqual(ui.scrolls, [{ layout, options: { behavior: 'smooth', block: 'start', inline: 'nearest' }, style: { scrollMarginTop: '7rem' } }]);
      ui.render({ players: [...players], rankingData: { ...data } });
      ui.frame();
      assert.equal(ui.scrolls.length, 1);
      const navigation = elements(tree).find(element => element.props?.ariaLabel === 'Sezioni Paitone Arena League');
      navigation.props.onSelect('matches');
      ui.render();
      navigation.props.onSelect('ranking');
      ui.render();
      ui.frame();
      assert.equal(ui.scrolls.length, 1);
    } finally { ui.close(); }
  }
});

test('late player data triggers scrolling but absent or anonymous players do not', () => {
  const ui = harness();
  try {
    ui.render({ players: [], rankingData: { ...data, participantIds: [] } });
    ui.frame();
    assert.equal(ui.scrolls.length, 0);
    ui.render();
    ui.frame();
    assert.equal(ui.scrolls.length, 1);
  } finally { ui.close(); }
  for (const loggedInPlayerId of [undefined, 'missing']) {
    const other = harness();
    try { other.render({ loggedInPlayerId }); other.frame(); assert.deepEqual(other.scrolls, []); }
    finally { other.close(); }
  }
});

test('editing filters cancels pending automatic scrolling', () => {
  const ui = harness();
  try {
    const tree = ui.render();
    const search = elements(tree).find(element => element.type === 'input' && element.props.type === 'search');
    search.props.onChange({ target: { value: 'Alfa' } });
    ui.render();
    ui.frame();
    assert.deepEqual(ui.scrolls, []);
  } finally { ui.close(); }
});

test('leaving the ranking or unmounting cancels a pending scroll', () => {
  const ui = harness();
  try {
    const tree = ui.render();
    const navigation = elements(tree).find(element => element.props?.ariaLabel === 'Sezioni Paitone Arena League');
    navigation.props.onSelect('matches');
    ui.render();
    ui.frame();
    assert.deepEqual(ui.scrolls, []);
  } finally { ui.close(); }
  const other = harness();
  other.render();
  other.close();
  other.frame();
  assert.deepEqual(other.scrolls, []);
});
