import { enableDiagramZoom } from '../src/scripts/diagram-zoom';

type Listener = (event: unknown) => void;

/** Just enough of an element for the viewer: the site tests run without a DOM. */
class FakeElement {
  readonly listeners = new Map<string, Listener>();
  readonly style = { transform: '' };
  readonly classList = { add: () => {}, remove: () => {} };
  readonly children: FakeElement[] = [];
  readonly clientWidth = 1000;
  readonly clientHeight = 800;
  readonly viewBox = { baseVal: { width: 100, height: 100 } };
  parent: FakeElement | null = null;
  className = '';
  removed = false;

  constructor(readonly tag: string) {}

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) node.parent = this;
    this.children.push(...nodes);
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, listener);
  }
  closest(selector: string): FakeElement | null {
    const matches = selector.startsWith('.')
      ? this.className === selector.slice(1)
      : this.tag === selector;
    return matches ? this : (this.parent?.closest(selector) ?? null);
  }
  querySelector(): FakeElement | null {
    return this.children.find((child) => child.tag === 'svg') ?? null;
  }
  cloneNode(): FakeElement {
    return new FakeElement(this.tag);
  }
  remove(): void {
    this.removed = true;
  }
  removeAttribute(): void {}
  setAttribute(): void {}
  setPointerCapture(): void {}
}

/** Opens the viewer on one diagram and returns its parts. */
function openViewer() {
  const body = new FakeElement('body');
  const listeners = new Map<string, Listener>();
  enableDiagramZoom({
    body,
    createElement: (tag: string) => new FakeElement(tag),
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    removeEventListener: () => {},
    querySelector: () => null,
  } as unknown as Document);

  const diagram = new FakeElement('pre');
  diagram.className = 'mermaid';
  diagram.append(new FakeElement('svg'));
  listeners.get('click')?.({ target: diagram });

  const viewer = body.children[0]!;
  const [stage, toolbar] = viewer.children as [FakeElement, FakeElement];
  return { viewer, svg: stage.children[0]!, toolbar };
}

/** A click as the browser sends it: after a pointer capture, pointerup targets the viewer. */
function press(viewer: FakeElement, target: FakeElement, move = 0): void {
  const captured = target.closest('.diagram-viewer__toolbar') === null;
  viewer.listeners.get('pointerdown')?.({ target, clientX: 0, clientY: 0, pointerId: 1 });
  if (move) viewer.listeners.get('pointermove')?.({ clientX: move, clientY: 0 });
  viewer.listeners.get('pointerup')?.({ target: captured ? viewer : target });
}

describe('diagram zoom viewer', () => {
  it('stays open on a toolbar button', () => {
    const { viewer, toolbar } = openViewer();
    for (const button of toolbar.children) press(viewer, button);
    expect(viewer.removed).toBe(false);
  });

  it('stays open on a click on the diagram', () => {
    const { viewer, svg } = openViewer();
    press(viewer, svg);
    expect(viewer.removed).toBe(false);
  });

  it('stays open after a drag that started on the backdrop', () => {
    const { viewer } = openViewer();
    press(viewer, viewer, 20);
    expect(viewer.removed).toBe(false);
  });

  it('closes on a click on the backdrop', () => {
    const { viewer } = openViewer();
    press(viewer, viewer);
    expect(viewer.removed).toBe(true);
  });
});
