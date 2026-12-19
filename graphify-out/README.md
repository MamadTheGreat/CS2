# Graphify outputs for CS2

This folder contains Graphify's generated views of the repository at commit `a16cf9b19cd345eef9d6862f4262a2751e1adb61` (2026-12-19).

## Generated files

- `graph.json`: graph data, currently 1,782 nodes and 3,743 edges across 98 communities.
- `GRAPH_REPORT.md`: build summary, hubs, connections, communities, and suggested questions.
- `graph.html`: interactive graph explorer.
- `GRAPH_TREE.html`: collapsible tree view.
- `CS2-callflow.html`: architecture and call-flow diagrams.
- `graph.graphml`: graph for Gephi or yEd.
- `wiki/`: generated community and symbol articles.
- `manifest.json` and `cache/`: Graphify source and extraction cache metadata.

## Build scope and limitations

The 2026-12-19 run refreshed the code graph and regenerated the report, interactive graph, call-flow view, tree, GraphML, and wiki. Graphify detected 116 repository files overall (59 code files, 10 document files, and 47 images), but its local semantic extraction step could not complete because no Gemini/Google API key was configured. The current graph therefore has no image nodes, and document semantics may still reflect the prior extraction; it must not be treated as a complete refresh of all documents and images.

The SVG export was not produced because Graphify's environment does not include `matplotlib`. No project source code was changed for this update.

To refresh the structural code graph after code changes, run `graphify update . --force` from the repository root. A full semantic refresh of documents and images requires a configured Graphify LLM backend.
