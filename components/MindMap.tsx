import React, { useRef, useEffect, useCallback } from 'react';
import * as d3 from 'd3';
import type { MindMapNode } from '../types';

interface MindMapProps {
  data: MindMapNode;
  layoutKey?: string;
}

type InternalNode = d3.HierarchyNode<MindMapNode> & {
  data: MindMapNode;
  depth: number;
  parent: InternalNode | null;
  _children?: InternalNode[];
  children?: InternalNode[];
  x?: number;
  y?: number;
  x0?: number;
  y0?: number;
  lines?: string[];
  cardWidth?: number;
  cardHeight?: number;
  each: (fn: (node: InternalNode) => void) => InternalNode;
  descendants: () => InternalNode[];
  links: () => Array<{ source: InternalNode; target: InternalNode }>;
};

const DEPTH_ACCENTS = [
  '#38bdf8', // sky-400 (root)
  '#2dd4bf', // teal-400
  '#818cf8', // indigo-400
  '#fbbf24', // amber-400
  '#f472b6', // pink-400
  '#34d399', // emerald-400
];

const COLUMN_STEP = 310;
const BASE_ROW_UNIT = 72;
const LINE_HEIGHT = 17;

function wrapLabel(text: string, maxCharsPerLine: number): string[] {
  const cleaned = (text || 'Untitled').trim().replace(/\s+/g, ' ');
  if (cleaned.length <= maxCharsPerLine) {
    return [cleaned];
  }

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length > maxCharsPerLine) {
        lines.push(word.slice(0, maxCharsPerLine - 1) + '…');
      } else {
        current = word;
      }
      continue;
    }

    if (current.length + 1 + word.length <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (lines.length >= 3) {
        const last = lines[2];
        lines[2] = last.length >= maxCharsPerLine ? `${last.slice(0, maxCharsPerLine - 1)}…` : `${last}…`;
        return lines;
      }
      current = word.length > maxCharsPerLine ? `${word.slice(0, maxCharsPerLine - 1)}…` : word;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines.slice(0, 3);
}

function measureNode(node: InternalNode) {
  const isRoot = node.depth === 0;
  const maxChars = isRoot ? 24 : 26;
  const lines = wrapLabel(node.data.name, maxChars);
  const longestLine = Math.max(...lines.map((l) => l.length), 6);
  const estimatedTextWidth = longestLine * (isRoot ? 8.2 : 7.4);
  const hasSubtree = Boolean(
    (node.children && node.children.length > 0) ||
    (node._children && node._children.length > 0)
  );
  const rightPadding = hasSubtree ? 42 : 20;
  const cardWidth = Math.min(isRoot ? 244 : 232, Math.max(120, Math.ceil(estimatedTextWidth + 24 + rightPadding)));
  const cardHeight = Math.max(isRoot ? 46 : 38, lines.length * LINE_HEIGHT + 20);

  node.lines = lines;
  node.cardWidth = cardWidth;
  node.cardHeight = cardHeight;
}

function countHiddenChildren(node: InternalNode): number {
  return node._children ? node._children.length : 0;
}

function collapseSubtree(node: InternalNode) {
  if (node.children) {
    node._children = node.children;
    node._children.forEach(collapseSubtree);
    node.children = undefined;
  }
}

function expandSubtree(node: InternalNode) {
  if (node._children) {
    node.children = node._children;
    node._children = undefined;
  }
  if (node.children) {
    node.children.forEach(expandSubtree);
  }
}

function collapseToLevelOne(root: InternalNode) {
  if (root._children) {
    root.children = root._children;
    root._children = undefined;
  }
  if (root.children) {
    root.children.forEach(collapseSubtree);
  }
}

const MindMap: React.FC<MindMapProps> = ({ data, layoutKey }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const rootRef = useRef<InternalNode | null>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const updateFnRef = useRef<((source: InternalNode, shouldFit?: boolean) => void) | null>(null);
  const fitViewFnRef = useRef<((animate?: boolean) => void) | null>(null);

  useEffect(() => {
    if (!data || !svgRef.current || !containerRef.current) return;

    const svgEl = svgRef.current;
    const containerEl = containerRef.current;

    // Build a fresh hierarchy without mutating the incoming `data` prop
    const root = d3.hierarchy<MindMapNode>(data) as InternalNode;
    root.each((n) => measureNode(n as InternalNode));

    const totalNodes = root.descendants().length;
    // Show full map when compact; otherwise expand root's direct branches cleanly
    if (totalNodes > 24 && root.children) {
      root.children.forEach((child) => collapseSubtree(child));
    }

    root.x0 = 0;
    root.y0 = 0;
    rootRef.current = root;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const g = svg.append('g').attr('class', 'mindmap-viewport');
    const linksLayer = g.append('g').attr('class', 'links-layer');
    const nodesLayer = g.append('g').attr('class', 'nodes-layer');

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 2.5])
      .on('zoom', (event) => {
        g.attr('transform', event.transform.toString());
      });

    svg.call(zoom);
    zoomRef.current = zoom;

    const treeLayout = d3
      .tree<MindMapNode>()
      .nodeSize([BASE_ROW_UNIT, COLUMN_STEP])
      .separation((a, b) => {
        const nodeA = a as InternalNode;
        const nodeB = b as InternalNode;
        const heightA = nodeA.cardHeight ?? 44;
        const heightB = nodeB.cardHeight ?? 44;
        const neededGap = (heightA + heightB) / 2 + (a.parent === b.parent ? 16 : 28);
        return Math.max(1, neededGap / BASE_ROW_UNIT);
      });

    const linkGenerator = (
      source: { x: number; y: number },
      target: { x: number; y: number }
    ): string => {
      const midY = (source.y + target.y) / 2;
      return `M ${source.y} ${source.x} C ${midY} ${source.x}, ${midY} ${target.x}, ${target.y} ${target.x}`;
    };

    const fitToView = (animate = true) => {
      const currentRoot = rootRef.current;
      if (!currentRoot) return;

      const width = containerEl.clientWidth;
      const height = containerEl.clientHeight;
      if (width <= 0 || height <= 0) return;

      const visibleNodes = currentRoot.descendants() as InternalNode[];
      if (visibleNodes.length === 0) return;

      let minY = Infinity;
      let maxY = -Infinity;
      let minX = Infinity;
      let maxX = -Infinity;

      for (const n of visibleNodes) {
        const nx = n.x ?? 0;
        const ny = n.y ?? 0;
        const cw = n.cardWidth ?? 220;
        const ch = n.cardHeight ?? 44;

        minY = Math.min(minY, ny);
        maxY = Math.max(maxY, ny + cw + 18);
        minX = Math.min(minX, nx - ch / 2);
        maxX = Math.max(maxX, nx + ch / 2);
      }

      const padding = 48;
      const contentWidth = Math.max(1, maxY - minY);
      const contentHeight = Math.max(1, maxX - minX);

      const scaleX = (width - padding * 2) / contentWidth;
      const scaleY = (height - padding * 2) / contentHeight;
      const scale = Math.max(0.25, Math.min(1.05, scaleX, scaleY));

      const translateX = (width - contentWidth * scale) / 2 - minY * scale;
      const translateY = (height - contentHeight * scale) / 2 - minX * scale;

      const transform = d3.zoomIdentity.translate(translateX, translateY).scale(scale);

      if (animate) {
        svg.transition().duration(450).call(zoom.transform, transform);
      } else {
        svg.call(zoom.transform, transform);
      }
    };

    fitViewFnRef.current = fitToView;

    const update = (source: InternalNode, shouldFit = false) => {
      const duration = 350;
      treeLayout(root);

      const nodes = root.descendants() as InternalNode[];
      const links = root.links() as Array<{ source: InternalNode; target: InternalNode }>;

      nodes.forEach((d) => {
        d.y = d.depth * COLUMN_STEP;
      });

      const sourceX0 = source.x0 ?? source.x ?? 0;
      const sourceY0 = source.y0 ?? source.y ?? 0;
      const sourceW = source.cardWidth ?? 220;

      // ** Nodes **
      const nodeSel = nodesLayer
        .selectAll<SVGGElement, InternalNode>('g.mm-node')
        .data(nodes, (d) => d.data.id);

      const nodeEnter = nodeSel
        .enter()
        .append('g')
        .attr('class', 'mm-node')
        .attr('transform', `translate(${sourceY0},${sourceX0})`)
        .style('opacity', 0)
        .style('cursor', (d) => (d.children || d._children ? 'pointer' : 'default'))
        .on('click', (event, d) => {
          event.stopPropagation();
          if (d._children) {
            d.children = d._children;
            d._children = undefined;
            update(d, false);
          } else if (d.children) {
            d._children = d.children;
            d.children = undefined;
            update(d, false);
          }
        });

      // Card background
      nodeEnter
        .append('rect')
        .attr('class', 'mm-card')
        .attr('rx', 10)
        .attr('ry', 10)
        .attr('x', 0)
        .attr('y', (d) => -(d.cardHeight ?? 44) / 2)
        .attr('width', (d) => d.cardWidth ?? 220)
        .attr('height', (d) => d.cardHeight ?? 44)
        .attr('fill', (d) => (d.depth === 0 ? '#0c4a6e' : '#1f2937'))
        .attr('stroke', (d) => DEPTH_ACCENTS[d.depth % DEPTH_ACCENTS.length])
        .attr('stroke-width', (d) => (d.depth === 0 ? 2 : 1.5))
        .attr('stroke-opacity', (d) => (d.depth === 0 ? 0.95 : 0.7));

      // Left accent stripe
      nodeEnter
        .append('rect')
        .attr('class', 'mm-accent')
        .attr('rx', 3)
        .attr('ry', 3)
        .attr('x', 0)
        .attr('y', (d) => -(d.cardHeight ?? 44) / 2)
        .attr('width', 5)
        .attr('height', (d) => d.cardHeight ?? 44)
        .attr('fill', (d) => DEPTH_ACCENTS[d.depth % DEPTH_ACCENTS.length]);

      // Multi-line label text
      nodeEnter
        .append('text')
        .attr('class', 'mm-label')
        .attr('x', 14)
        .attr('fill', (d) => (d.depth === 0 ? '#f0f9ff' : '#f3f4f6'))
        .attr('font-size', (d) => (d.depth === 0 ? '14px' : '13px'))
        .attr('font-weight', (d) => (d.depth === 0 ? '700' : d.depth === 1 ? '600' : '400'))
        .style('user-select', 'none')
        .each(function (d) {
          const textEl = d3.select(this);
          const lines = d.lines ?? [d.data.name];
          const startY = -((lines.length - 1) * LINE_HEIGHT) / 2 + 4;
          lines.forEach((line, idx) => {
            textEl
              .append('tspan')
              .attr('x', 14)
              .attr('y', startY + idx * LINE_HEIGHT)
              .text(line);
          });
        });

      nodeEnter.append('title').text((d) => d.data.name);

      // Expand/collapse badge group on right edge
      const badgeEnter = nodeEnter
        .append('g')
        .attr('class', 'mm-badge')
        .attr('transform', (d) => `translate(${(d.cardWidth ?? 220) - 18}, 0)`);

      badgeEnter
        .append('circle')
        .attr('class', 'mm-badge-circle')
        .attr('r', 12);

      badgeEnter
        .append('text')
        .attr('class', 'mm-badge-text')
        .attr('text-anchor', 'middle')
        .attr('dy', '0.35em')
        .attr('font-size', '10px')
        .attr('font-weight', '700')
        .style('user-select', 'none');

      // Merge enter + update
      const nodeUpdate = nodeEnter.merge(nodeSel);

      nodeUpdate
        .transition()
        .duration(duration)
        .attr('transform', (d) => `translate(${d.y ?? 0},${d.x ?? 0})`)
        .style('opacity', 1);

      nodeUpdate
        .select<SVGRectElement>('rect.mm-card')
        .attr('fill', (d) =>
          d.depth === 0 ? '#0c4a6e' : d._children ? '#1e293b' : '#1f2937'
        )
        .attr('stroke-opacity', (d) => (d._children ? 1 : d.depth === 0 ? 0.95 : 0.65));

      nodeUpdate
        .select<SVGGElement>('g.mm-badge')
        .style('display', (d) => (d.children || d._children ? null : 'none'));

      nodeUpdate
        .select<SVGCircleElement>('circle.mm-badge-circle')
        .attr('fill', (d) => (d._children ? '#0d9488' : '#334155'))
        .attr('stroke', (d) => (d._children ? '#5eead4' : '#64748b'))
        .attr('stroke-width', 1.2);

      nodeUpdate
        .select<SVGTextElement>('text.mm-badge-text')
        .attr('fill', (d) => (d._children ? '#f0fdfa' : '#cbd5e1'))
        .text((d) => {
          if (d._children) {
            const count = countHiddenChildren(d);
            return `+${count}`;
          }
          return '−';
        });

      // Exit nodes
      nodeSel
        .exit<InternalNode>()
        .transition()
        .duration(duration)
        .attr('transform', `translate(${source.y ?? 0},${source.x ?? 0})`)
        .style('opacity', 0)
        .remove();

      // ** Links **
      const linkSel = linksLayer
        .selectAll<SVGPathElement, { source: InternalNode; target: InternalNode }>('path.mm-link')
        .data(links, (d) => d.target.data.id);

      const linkEnter = linkSel
        .enter()
        .append('path')
        .attr('class', 'mm-link')
        .attr('fill', 'none')
        .attr('stroke', (d) => DEPTH_ACCENTS[d.target.depth % DEPTH_ACCENTS.length])
        .attr('stroke-opacity', 0.45)
        .attr('stroke-width', 2)
        .attr('d', () => {
          const origin = { x: sourceX0, y: sourceY0 + sourceW };
          return linkGenerator(origin, origin);
        });

      linkEnter
        .merge(linkSel)
        .transition()
        .duration(duration)
        .attr('d', (d) => {
          const s = { x: d.source.x ?? 0, y: (d.source.y ?? 0) + (d.source.cardWidth ?? 220) };
          const t = { x: d.target.x ?? 0, y: d.target.y ?? 0 };
          return linkGenerator(s, t);
        });

      linkSel
        .exit<{ source: InternalNode; target: InternalNode }>()
        .transition()
        .duration(duration)
        .attr('d', () => {
          const dest = { x: source.x ?? 0, y: (source.y ?? 0) + sourceW };
          return linkGenerator(dest, dest);
        })
        .style('opacity', 0)
        .remove();

      // Save positions for next transition
      nodes.forEach((d) => {
        d.x0 = d.x;
        d.y0 = d.y;
      });

      if (shouldFit) {
        fitToView(false);
      }
    };

    updateFnRef.current = update;
    update(root, true);
  }, [data]);

  useEffect(() => {
    if (!containerRef.current) return;
    const rafId = requestAnimationFrame(() => {
      if (!containerRef.current) return;
      if (containerRef.current.clientWidth > 0 && containerRef.current.clientHeight > 0) {
        fitViewFnRef.current?.(true);
      }
    });
    return () => cancelAnimationFrame(rafId);
  }, [layoutKey]);

  const handleZoomIn = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select(svgRef.current).transition().duration(250).call(zoomRef.current.scaleBy, 1.25);
  }, []);

  const handleZoomOut = useCallback(() => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select(svgRef.current).transition().duration(250).call(zoomRef.current.scaleBy, 0.8);
  }, []);

  const handleFitView = useCallback(() => {
    fitViewFnRef.current?.(true);
  }, []);

  const handleExpandAll = useCallback(() => {
    if (!rootRef.current || !updateFnRef.current) return;
    expandSubtree(rootRef.current);
    updateFnRef.current(rootRef.current, false);
    setTimeout(() => fitViewFnRef.current?.(true), 50);
  }, []);

  const handleCollapseAll = useCallback(() => {
    if (!rootRef.current || !updateFnRef.current) return;
    collapseToLevelOne(rootRef.current);
    updateFnRef.current(rootRef.current, false);
    setTimeout(() => fitViewFnRef.current?.(true), 50);
  }, []);

  return (
    <div
      ref={containerRef}
      className="relative flex-1 w-full min-h-[480px] bg-gray-900/90 rounded-lg shadow-inner overflow-hidden border border-gray-700/80"
    >
      <svg ref={svgRef} className="absolute inset-0 block w-full h-full cursor-grab active:cursor-grabbing" />

      <div className="absolute top-3 right-3 flex flex-wrap items-center gap-1.5 bg-gray-800/90 backdrop-blur-sm border border-gray-700 rounded-lg p-1.5 shadow-lg">
        <button
          type="button"
          onClick={handleExpandAll}
          className="px-2.5 py-1 text-xs font-medium text-gray-200 hover:text-white hover:bg-gray-700 rounded transition-colors"
          title="Expand all branches"
        >
          Expand All
        </button>
        <button
          type="button"
          onClick={handleCollapseAll}
          className="px-2.5 py-1 text-xs font-medium text-gray-200 hover:text-white hover:bg-gray-700 rounded transition-colors"
          title="Collapse branches"
        >
          Collapse
        </button>
        <div className="w-px h-4 bg-gray-700 mx-0.5" />
        <button
          type="button"
          onClick={handleZoomOut}
          className="w-7 h-7 flex items-center justify-center text-sm font-semibold text-gray-200 hover:text-white hover:bg-gray-700 rounded transition-colors"
          title="Zoom out"
          aria-label="Zoom out"
        >
          −
        </button>
        <button
          type="button"
          onClick={handleZoomIn}
          className="w-7 h-7 flex items-center justify-center text-sm font-semibold text-gray-200 hover:text-white hover:bg-gray-700 rounded transition-colors"
          title="Zoom in"
          aria-label="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          onClick={handleFitView}
          className="px-2.5 py-1 text-xs font-medium text-sky-300 hover:text-sky-200 hover:bg-gray-700 rounded transition-colors"
          title="Fit mind map to view"
        >
          Fit
        </button>
      </div>

      <div className="absolute bottom-3 left-3 pointer-events-none bg-gray-900/75 backdrop-blur-sm border border-gray-800 rounded px-2.5 py-1 text-xs text-gray-400">
        Click nodes to expand/collapse • Drag to pan • Scroll to zoom
      </div>
    </div>
  );
};

export default MindMap;
