import React, { useEffect, useRef } from 'react';
import * as d3 from 'd3';
import { GraphData, GraphNode, GraphEdge } from '../types';

interface GraphCanvasProps {
  data: GraphData;
  onNodeClick: (node: GraphNode) => void;
  onEdgeClick: (edge: GraphEdge) => void;
  searchQuery: string;
}

const GraphCanvas: React.FC<GraphCanvasProps> = ({ data, onNodeClick, onEdgeClick, searchQuery }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!svgRef.current || !data.nodes.length) {
      console.log('[GraphMind] GraphCanvas: skip layout (missing ref or nodes.length===0)');
      return;
    }

    console.log('[GraphMind] GraphCanvas: start layout', {
      nodes: data.nodes.length,
      edges: data.edges.length,
    });

    let simulation: d3.Simulation<GraphNode, undefined> | null = null;

    try {

    const width = containerRef.current?.clientWidth || 800;
    const height = containerRef.current?.clientHeight || 600;

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const g = svg.append("g");

    // Zoom behavior
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 4])
      .on("zoom", (event) => {
        g.attr("transform", event.transform);
      });

    svg.call(zoom);

    // Initial transform
    svg.call(zoom.transform, d3.zoomIdentity.translate(width / 2, height / 2).scale(0.8));

    // Force simulation
    simulation = d3.forceSimulation<GraphNode>(data.nodes)
      .force("link", d3.forceLink<GraphNode, GraphEdge>(data.edges)
        .id(d => d.id)
        .distance(100))
      .force("charge", d3.forceManyBody().strength(-150))
      .force("center", d3.forceCenter(0, 0))
      .force("collision", d3.forceCollide().radius(50));

    // Arrow markers
    svg.append("defs").append("marker")
      .attr("id", "arrowhead")
      .attr("viewBox", "-0 -5 10 10")
      .attr("refX", 25)
      .attr("refY", 0)
      .attr("orient", "auto")
      .attr("markerWidth", 5)
      .attr("markerHeight", 5)
      .attr("xoverflow", "visible")
      .append("svg:path")
      .attr("d", "M 0,-5 L 10 ,0 L 0,5")
      .attr("fill", "#141414")
      .style("stroke", "none");

    const link = g.append("g")
      .attr("stroke", "#141414")
      .attr("stroke-opacity", 0.4)
      .selectAll("line")
      .data(data.edges)
      .join("line")
      .attr("stroke-width", 1)
      .attr("stroke-dasharray", d => (d as GraphEdge).label === "associates" ? "4" : "0")
      .attr("marker-end", "url(#arrowhead)")
      .on("click", (event, d) => {
        event.stopPropagation();
        onEdgeClick(d as GraphEdge);
      })
      .style("cursor", "pointer");

    const edgeLabels = g.append("g")
      .selectAll("text")
      .data(data.edges)
      .join("text")
      .attr("font-size", 7)
      .attr("font-family", "JetBrains Mono")
      .attr("font-style", "italic")
      .attr("fill", "#141414")
      .attr("opacity", 0.6)
      .attr("text-anchor", "middle")
      .text(d => (d as GraphEdge).label);

    const node = g.append("g")
      .selectAll("g")
      .data(data.nodes)
      .join("g")
      .on("click", (event, d) => {
        event.stopPropagation();
        onNodeClick(d as GraphNode);
      })
      .call(d3.drag<SVGGElement, GraphNode>()
        .on("start", dragstarted)
        .on("drag", dragged)
        .on("end", dragended) as any);

    node.append("circle")
      .attr("r", 22)
      .attr("fill", d => (d as GraphNode).type === "Root" ? "#141414" : "#E4E3E0")
      .attr("stroke", "#141414")
      .attr("stroke-width", 1)
      .style("transition", "all 0.3s")
      .style("filter", d => isMatch(d as GraphNode, searchQuery) ? "drop-shadow(0 0 12px rgba(20, 20, 20, 0.4))" : "none")
      .attr("stroke-width", d => isMatch(d as GraphNode, searchQuery) ? 3 : 1)
      .attr("opacity", d => (searchQuery && !isMatch(d as GraphNode, searchQuery)) ? 0.2 : 1);

    node.append("text")
      .attr("dy", 35)
      .attr("text-anchor", "middle")
      .attr("font-size", 9)
      .attr("font-weight", "700")
      .attr("font-family", "Inter")
      .attr("text-transform", "uppercase")
      .attr("letter-spacing", "0.05em")
      .text(d => (d as GraphNode).label)
      .attr("fill", "#141414")
      .attr("opacity", d => (searchQuery && !isMatch(d as GraphNode, searchQuery)) ? 0.2 : 1);

    simulation.on("tick", () => {
      link
        .attr("x1", (d: any) => d.source.x)
        .attr("y1", (d: any) => d.source.y)
        .attr("x2", (d: any) => d.target.x)
        .attr("y2", (d: any) => d.target.y);

      edgeLabels
        .attr("x", (d: any) => (d.source.x + d.target.x) / 2)
        .attr("y", (d: any) => (d.source.y + d.target.y) / 2);

      node.attr("transform", (d: any) => `translate(${d.x},${d.y})`);
    });

    console.log('[GraphMind] GraphCanvas: simulation wired');

    function dragstarted(event: any) {
      if (!event.active && simulation) simulation.alphaTarget(0.3).restart();
      event.subject.fx = event.subject.x;
      event.subject.fy = event.subject.y;
    }

    function dragged(event: any) {
      event.subject.fx = event.x;
      event.subject.fy = event.y;
    }

    function dragended(event: any) {
      if (!event.active) simulation?.alphaTarget(0);
      event.subject.fx = null;
      event.subject.fy = null;
    }

    } catch (e) {
      console.error(
        '[GraphMind] GraphCanvas: layout crashed (often invalid link endpoints vs node ids)',
        e,
        {
          nodes: data.nodes.length,
          edges: data.edges.length,
          edgeSample: data.edges.slice(0, 3),
        }
      );
    }

    return () => {
      simulation?.stop();
    };
  }, [data, onNodeClick, onEdgeClick, searchQuery]);

  function getNodeColor(type: string) {
    const colors: Record<string, string> = {
      Person: "#3b82f6",
      Concept: "#10b981",
      Event: "#f59e0b",
      Organization: "#8b5cf6",
      Place: "#ef4444",
      default: "#6b7280"
    };
    return colors[type] || colors.default;
  }

  function isMatch(node: GraphNode, query: string) {
    if (!query) return false;
    const q = query.toLowerCase();
    return node.label.toLowerCase().includes(q) || node.type.toLowerCase().includes(q);
  }

  return (
    <div ref={containerRef} className="w-full h-full bg-slate-50 relative overflow-hidden flex-1">
      <svg ref={svgRef} className="w-full h-full" />
    </div>
  );
};

export default GraphCanvas;
