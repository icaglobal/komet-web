/**
 * Shows a concept's axioms the way Komet desktop's concept view does: the concept under its
 * necessary or sufficient sets, with roles as "∃ (Role type) ➞ concept".
 *
 * The service sends each axiom tree (a DiTree) as text, one vertex a line, children indented
 * beneath their parent and a vertex's properties as "•Name: value" lines:
 *
 *   [0]➞[3] Definition root
 *     [3]➞[2] Necessary set
 *       [2]➞[1] And
 *         [1] Concept reference: Tinkar root concept [UUID 7c21b6c5-…]
 *
 * That text is parsed back into a tree here. Text that does not parse is shown as it came.
 */

type AxiomNode = {
  /** The vertex's meaning: "Definition root", "Necessary set", "And", "Role", "Concept reference: X", … */
  label: string;
  properties: Record<string, string>;
  children: AxiomNode[];
};

const VERTEX = /^(\s*)\[\d+\](?:➞\[[\d,\s]+\])?\s+(.*)$/;
const PROPERTY = /^\s*•\s*([^:]+):\s*(.*)$/;
/** The identifier the service appends to a concept's name: " [UUID …]", " [SCTID …]". */
const IDENTIFIER = /\s*\[(?:UUID|SCTID|[A-Z]+ID)\s[^\]]*\]\s*$/;

function withoutIdentifier(text: string): string {
  return text.replace(IDENTIFIER, '').trim();
}

/** The axiom tree in the service's text, or null when the text is not one. */
function parseAxiomTree(text: string): AxiomNode | null {
  const roots: AxiomNode[] = [];
  const open: { indent: number; node: AxiomNode }[] = [];
  let last: AxiomNode | null = null;

  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const vertex = VERTEX.exec(line);
    if (vertex) {
      const indent = vertex[1].length;
      const node: AxiomNode = { label: vertex[2].trim(), properties: {}, children: [] };
      while (open.length > 0 && open[open.length - 1].indent >= indent) open.pop();
      if (open.length === 0) roots.push(node);
      else open[open.length - 1].node.children.push(node);
      open.push({ indent, node });
      last = node;
      continue;
    }
    const property = PROPERTY.exec(line);
    if (property && last) {
      last.properties[property[1].trim()] = property[2].trim();
      continue;
    }
    return null;
  }
  return roots.length === 1 ? roots[0] : null;
}

const CONCEPT = /^Concept reference:\s*(.*)$/;

function conceptOf(node: AxiomNode): string | null {
  const match = CONCEPT.exec(node.label);
  return match ? withoutIdentifier(match[1]) : null;
}

/** An "And" adds nothing on screen: its children are listed where it stands. */
function flatten(nodes: AxiomNode[]): AxiomNode[] {
  return nodes.flatMap((n) => (n.label === 'And' ? flatten(n.children) : [n]));
}

function operatorSymbol(operator: string | undefined): string {
  const name = (operator ?? '').toLowerCase();
  if (name.includes('universal')) return '∀';
  if (name.includes('existential')) return '∃';
  return withoutIdentifier(operator ?? '');
}

function AxiomPart({ node }: { node: AxiomNode }) {
  const concept = conceptOf(node);
  if (concept !== null) {
    return <div className="axiom-concept">{concept}</div>;
  }

  if (node.label === 'Role') {
    const operator = operatorSymbol(node.properties['Role operator']);
    const type = withoutIdentifier(node.properties['Role type'] ?? 'Role');
    const parts = flatten(node.children);
    const target = parts.length === 1 ? conceptOf(parts[0]) : null;
    if (target !== null) {
      return (
        <div className="axiom-concept">
          <span className="axiom-symbol">{operator}</span> ({type}) <span className="axiom-symbol">➞</span> {target}
        </div>
      );
    }
    return (
      <div className="axiom-group">
        <div className="axiom-group-label">
          <span className="axiom-symbol">{operator}</span> {type === 'Role group' ? 'Role group' : `(${type})`}
        </div>
        <div className="axiom-group-body">
          {parts.map((part, i) => <AxiomPart key={i} node={part} />)}
        </div>
      </div>
    );
  }

  // A set, feature or anything else: its name, any properties, then what it holds.
  const properties = Object.entries(node.properties);
  const set = node.label.toLowerCase().endsWith(' set');
  return (
    <div className={set ? 'axiom-set' : 'axiom-group'}>
      <div className={set ? 'axiom-set-label' : 'axiom-group-label'}>{node.label}</div>
      {properties.length > 0 && (
        <div className="axiom-properties">
          {properties.map(([name, value]) => (
            <div key={name}>{name}: {withoutIdentifier(value)}</div>
          ))}
        </div>
      )}
      <div className={set ? 'axiom-set-body' : 'axiom-group-body'}>
        {flatten(node.children).map((part, i) => <AxiomPart key={i} node={part} />)}
      </div>
    </div>
  );
}

/** One axiom tree: the concept, ⊑ when it only has necessary sets and ≡ once one is sufficient. */
export function AxiomTree({ text, conceptName }: { text: string; conceptName: string }) {
  const root = parseAxiomTree(text);
  if (!root) {
    return <pre className="axiom-raw">{text.trim()}</pre>;
  }
  const sets = root.label === 'Definition root' ? root.children : [root];
  const sufficient = sets.some((s) => s.label.toLowerCase().startsWith('sufficient'));
  return (
    <div className="axiom-tree">
      <div className="axiom-concept axiom-root">
        <span className="axiom-symbol">{sufficient ? '≡' : '⊑'}</span> {conceptName}
      </div>
      <div className="axiom-root-body">
        {sets.map((set, i) => <AxiomPart key={i} node={set} />)}
      </div>
    </div>
  );
}
