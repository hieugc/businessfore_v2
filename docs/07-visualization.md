# Visual exploration

## Layers
1. Project map: modules, features, roles and dependencies.
2. Business execution: actions, sequence, branches, async/background edges and error paths.
3. Database ERD: keys, relationships, migration risks.
4. Code graph: project/module/namespace/type/method caller→callee relations.
5. Source viewer: method spans and Git SHA with Monaco Editor.

## Existing libraries
React Flow (`@xyflow/react`) for node UI, ELK.js for automatic layout, Mermaid for sequence/state, Monaco Editor for read-only source. Roslyn/MSBuildWorkspace indexes .NET types; TS Compiler API indexes React. This visual tooling is not part of the bootstrap UI yet; see phase P6.

## Traceability
A user selects `CRM.LEADS.ASSIGN` → sees authorization → validators → service call → external API → save → background notification. Clicking a step opens source file/method and impact map of other features using the same service. Preserve Git SHA on every mapping to avoid stale links. Do not present inferred dependencies as runtime-observed paths.
