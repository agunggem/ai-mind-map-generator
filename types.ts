
import type { SimulationNodeDatum } from 'd3';

// Extends d3's SimulationNodeDatum to include our custom properties
export interface MindMapNode extends SimulationNodeDatum {
  name: string;
  children?: MindMapNode[];
  _children?: MindMapNode[]; // For collapsing/expanding nodes
  id: string; // Unique ID for each node
  depth?: number;
}
