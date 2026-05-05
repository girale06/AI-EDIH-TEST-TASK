import React, { useState, useCallback, useRef } from 'react';
import { Upload, Search, Plus, Trash2, Edit3, X, FileText, ChevronRight, Share2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GraphData, GraphNode, GraphEdge } from './types';
import GraphCanvas from './components/GraphCanvas';

function gmLog(step: string, detail?: Record<string, unknown>): void {
  if (detail === undefined) console.log('[GraphMind]', step);
  else console.log('[GraphMind]', step, detail);
}

/** Coerce Gemini JSON (often numbers / nested refs) into string ids and labels. */
function scalarToString(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') {
    const t = v.trim();
    return t.length ? t : null;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'object' && v !== null && 'id' in v) {
    return scalarToString((v as { id: unknown }).id);
  }
  return null;
}

function normalizeGraphData(raw: unknown): GraphData {
  if (!raw || typeof raw !== 'object') return { nodes: [], edges: [] };
  const o = raw as { nodes?: unknown; edges?: unknown };

  const nodes: GraphNode[] = [];
  if (Array.isArray(o.nodes)) {
    for (const item of o.nodes) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const id = scalarToString(rec.id);
      const label = scalarToString(rec.label);
      const type = scalarToString(rec.type) ?? 'Concept';
      if (id && label) nodes.push({ id, label, type });
    }
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: GraphEdge[] = [];
  let edgesSkipped = 0;
  if (Array.isArray(o.edges)) {
    for (const item of o.edges) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const source = scalarToString(rec.source);
      const target = scalarToString(rec.target);
      const label = scalarToString(rec.label) ?? 'related';
      if (!source || !target) {
        edgesSkipped++;
        continue;
      }
      if (!nodeIds.has(source) || !nodeIds.has(target)) {
        edgesSkipped++;
        continue;
      }
      edges.push({ source, target, label });
    }
  }

  if (edgesSkipped > 0) {
    gmLog('normalize: dropped edges (bad endpoints vs node ids)', { edgesSkipped });
  }
  return { nodes, edges };
}

export default function App() {
  const [graphData, setGraphData] = useState<GraphData>({ nodes: [], edges: [] });
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdge | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setLoading(true);
    const formData = new FormData();
    formData.append('pdf', file);
    const t0 = performance.now();

    gmLog('upload: start', {
      filename: file.name,
      bytes: file.size,
      viteDev: import.meta.env.DEV,
    });

    try {
      gmLog(
        'config: Gemini runs on FastAPI (/api/build-graph). Use GEMINI_API_KEY in project-root .env and restart npm run dev:api'
      );

      // 1. Extract text from PDF via backend (Vite proxies /api to the Python server)
      gmLog('extract: POST /api/extract-text (proxied if using Vite dev server)');
      const extractResponse = await fetch('/api/extract-text', {
        method: 'POST',
        body: formData,
      });

      gmLog('extract: response', {
        ok: extractResponse.ok,
        status: extractResponse.status,
        statusText: extractResponse.statusText,
      });

      if (!extractResponse.ok) {
        let detail = extractResponse.statusText;
        try {
          const errBody = await extractResponse.json();
          gmLog('extract: error body', { errBody });
          if (typeof errBody?.detail === 'string') detail = errBody.detail;
          else if (errBody?.detail != null) detail = JSON.stringify(errBody.detail);
        } catch {
          /* ignore */
        }
        throw new Error(detail || 'Failed to extract text from PDF');
      }

      const extractJson = await extractResponse.json();
      const text = typeof extractJson?.text === 'string' ? extractJson.text : '';
      gmLog('extract: body', {
        textChars: text.length,
        preview: `${text.slice(0, 200).replace(/\s+/g, ' ')}${text.length > 200 ? '...' : ''}`,
      });

      if (!text.trim()) {
        throw new Error('PDF extraction returned no text.');
      }

      // 2. Gemini runs on FastAPI — check uvicorn for build-graph lines
      gmLog('build-graph: POST /api/build-graph');
      const tGraphStart = performance.now();

      const graphResponse = await fetch('/api/build-graph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });

      gmLog('build-graph: response', {
        ok: graphResponse.ok,
        status: graphResponse.status,
        elapsedMs: Math.round(performance.now() - tGraphStart),
      });

      if (!graphResponse.ok) {
        let detail = graphResponse.statusText;
        try {
          const errBody = await graphResponse.json();
          gmLog('build-graph: error body', { errBody });
          if (typeof errBody?.detail === 'string') detail = errBody.detail;
          else if (errBody?.detail != null) detail = JSON.stringify(errBody.detail);
        } catch {
          /* ignore */
        }
        throw new Error(detail || 'Failed to build graph on server');
      }

      const parsed: unknown = await graphResponse.json();

      if (parsed && typeof parsed === 'object') {
        const p = parsed as { nodes?: unknown; edges?: unknown };
        gmLog('build-graph: server JSON counts', {
          nodes: Array.isArray(p.nodes) ? p.nodes.length : 'missing or not array',
          edges: Array.isArray(p.edges) ? p.edges.length : 'missing or not array',
        });
      } else gmLog('build-graph: unexpected body type', { type: typeof parsed });

      const next = normalizeGraphData(parsed);
      gmLog('normalize: kept', {
        nodes: next.nodes.length,
        edges: next.edges.length,
      });

      if (next.nodes.length === 0) {
        gmLog('result: zero nodes after normalize — check Python logs build-graph');
        alert(
          'No entities made it into the graph after normalization. Check the browser console and the uvicorn terminal.'
        );
      }
      setGraphData(next);
      gmLog('upload: finished OK', {
        totalMs: Math.round(performance.now() - t0),
      });
    } catch (error) {
      console.error('[GraphMind] pipeline failed', error);
      const msg =
        error instanceof Error
          ? error.message
          : typeof error === 'object' && error !== null && JSON.stringify(error) !== '{}'
            ? JSON.stringify(error)
            : String(error);
      alert(
        `Could not build the graph: ${msg}\n\nUse two terminals: npm run dev:api (port 3000) and npm run dev (Vite), then open http://localhost:5173.`
      );
    } finally {
      gmLog('upload: finally — loading cleared', {
        totalMsSinceStart: Math.round(performance.now() - t0),
      });
      setLoading(false);
      event.target.value = '';
    }
  };

  const addNode = () => {
    const id = `node_${Date.now()}`;
    const newNode: GraphNode = { id, label: 'New Node', type: 'Concept' };
    setGraphData(prev => ({
      ...prev,
      nodes: [...prev.nodes, newNode]
    }));
    setSelectedNode(newNode);
  };

  const deleteNode = (id: string) => {
    setGraphData(prev => ({
      nodes: prev.nodes.filter(n => n.id !== id),
      edges: prev.edges.filter(e => 
        (typeof e.source === 'string' ? e.source !== id : e.source.id !== id) &&
        (typeof e.target === 'string' ? e.target !== id : e.target.id !== id)
      )
    }));
    setSelectedNode(null);
  };

  const deleteEdge = (edge: GraphEdge) => {
    setGraphData(prev => ({
      ...prev,
      edges: prev.edges.filter(e => e !== edge)
    }));
    setSelectedEdge(null);
  };

  const updateNode = (id: string, updates: Partial<GraphNode>) => {
    setGraphData(prev => ({
      ...prev,
      nodes: prev.nodes.map(n => n.id === id ? { ...n, ...updates } : n)
    }));
  };

  const addEdge = (sourceId: string, targetId: string, label: string) => {
    const newEdge: GraphEdge = { source: sourceId, target: targetId, label };
    setGraphData(prev => ({
      ...prev,
      edges: [...prev.edges, newEdge]
    }));
  };

  return (
    <div className="flex flex-col h-screen bg-[#E4E3E0] text-[#141414] font-sans overflow-hidden">
      {/* Header: Application Control Bar */}
      <header className="h-14 border-b border-[#141414] flex items-center px-4 justify-between bg-[#E4E3E0] shrink-0">
        <div className="flex items-center gap-6">
          <h1 className="text-lg font-bold tracking-tighter uppercase italic font-serif">GraphMind AI</h1>
          <div className="h-4 w-[1px] bg-[#141414] opacity-30"></div>
          <div className="flex items-center bg-white border border-[#141414] px-3 py-1 gap-2">
            <Search className="w-3 h-3 opacity-50" />
            <input
              type="text"
              placeholder="Query entities..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="bg-transparent outline-none text-xs w-64 placeholder:italic placeholder:text-[#141414]/30"
            />
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-[10px] font-mono text-right hidden sm:block leading-tight">
            <div className="opacity-50 uppercase">Gemini 2.0 Flash</div>
            <div className="text-green-700 font-bold">STATUS: CONNECTED</div>
          </div>
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={loading}
            className="bg-[#141414] text-[#E4E3E0] px-4 py-2 text-[10px] uppercase font-bold hover:bg-opacity-90 disabled:opacity-50 transition-all flex items-center gap-2"
          >
            {loading ? <div className="w-3 h-3 border border-white/30 border-t-white rounded-full animate-spin" /> : <Upload className="w-3 h-3" />}
            Import PDF
          </button>
          <input ref={fileInputRef} type="file" accept=".pdf" onChange={handleFileUpload} className="hidden" />
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 flex overflow-hidden">
        {/* Left Rail: PDF Analysis */}
        <aside className="w-64 border-r border-[#141414] flex flex-col bg-[#E4E3E0]/50">
          <div className="p-4 border-b border-[#141414] bg-white/50">
            <span className="text-[9px] uppercase font-bold opacity-50 block mb-1">Graph Statistics</span>
            <div className="flex gap-4">
              <div>
                <div className="text-xl font-bold">{graphData.nodes.length}</div>
                <div className="text-[9px] font-mono opacity-60 uppercase tracking-tighter">Nodes</div>
              </div>
              <div>
                <div className="text-xl font-bold">{graphData.edges.length}</div>
                <div className="text-[9px] font-mono opacity-60 uppercase tracking-tighter">Edges</div>
              </div>
            </div>
          </div>
          
          <div className="flex-1 overflow-hidden p-4">
            <div className="h-full border border-[#141414] border-dashed bg-white p-4 flex flex-col gap-4 overflow-y-auto">
              <h4 className="text-[10px] uppercase font-bold opacity-50 flex items-center gap-2">
                <FileText className="w-3 h-3" /> Source Context
              </h4>
              <p className="text-[11px] leading-relaxed italic text-gray-600 font-serif">
                Upload a document to extract a knowledge graph. Gemini will identify entities and relationships automatically.
              </p>
              
              <div className="mt-auto">
                <button 
                  onClick={addNode}
                  className="w-full border border-[#141414] py-2 text-[9px] uppercase font-bold hover:bg-[#141414] hover:text-[#E4E3E0] transition-colors"
                >
                  Create Manual Entity
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* Center: Graph Visualization */}
        <div className="flex-1 relative bg-white overflow-hidden">
          {/* Grid overlay background */}
          <div className="absolute inset-0 opacity-[0.05] pointer-events-none grid-bg"></div>
          
          {graphData.nodes.length === 0 && !loading ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-12 text-center">
              <div className="w-16 h-16 border border-[#141414] border-dashed rounded-full flex items-center justify-center mb-6 opacity-30">
                <Share2 className="w-6 h-6" />
              </div>
              <h2 className="text-base font-bold text-[#141414] uppercase italic font-serif">Canvas Empty</h2>
              <p className="max-w-[200px] text-[10px] uppercase font-bold opacity-40 tracking-tight mt-2">Initialize extraction by providing a source document</p>
            </div>
          ) : (
            <GraphCanvas 
              data={graphData} 
              onNodeClick={setSelectedNode} 
              onEdgeClick={setSelectedEdge}
              searchQuery={searchQuery}
            />
          )}
          
          {loading && (
            <div className="absolute inset-0 bg-white/80 backdrop-blur-[2px] flex flex-col items-center justify-center z-20">
              <div className="w-12 h-12 border-2 border-[#141414]/10 border-t-[#141414] rounded-full animate-spin" />
              <p className="mt-4 text-[10px] uppercase font-bold tracking-widest animate-pulse">Extraction in progress</p>
            </div>
          )}

          <div className="absolute bottom-4 left-4 flex gap-2">
            <div className="bg-white/90 border border-[#141414] px-2 py-1 text-[9px] font-mono uppercase">
              Nodes: {graphData.nodes.length} | Zoom: Dynamic
            </div>
          </div>
        </div>

        {/* Right Rail: Node Editor */}
        <AnimatePresence>
          {(selectedNode || selectedEdge) && (
            <motion.aside
              initial={{ x: 320 }}
              animate={{ x: 0 }}
              exit={{ x: 320 }}
              className="w-72 border-l border-[#141414] bg-white flex flex-col z-30"
            >
              <div className="p-4 border-b border-[#141414] bg-[#141414] text-[#E4E3E0] flex items-center justify-between">
                <div>
                  <span className="text-[9px] uppercase opacity-60 block mb-0.5 font-mono">Editor Panel</span>
                  <h2 className="text-lg font-bold italic font-serif">{selectedNode ? 'Entity Properties' : 'Relation Properties'}</h2>
                </div>
                <button onClick={() => { setSelectedNode(null); setSelectedEdge(null); }} className="hover:opacity-50 transition-opacity">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 flex-1 space-y-6 overflow-y-auto">
                {selectedNode && (
                  <>
                    <div>
                      <label className="text-[9px] uppercase font-bold opacity-50 block mb-2 tracking-widest">Label Name</label>
                      <input
                        type="text"
                        value={selectedNode.label}
                        onChange={(e) => updateNode(selectedNode.id, { label: e.target.value })}
                        className="w-full border-b border-[#141414] py-1 text-sm outline-none focus:border-opacity-100 font-medium"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] uppercase font-bold opacity-50 block mb-2 tracking-widest">Type Classification</label>
                      <select
                        value={selectedNode.type}
                        onChange={(e) => updateNode(selectedNode.id, { type: e.target.value })}
                        className="w-full bg-[#E4E3E0] p-1.5 text-xs outline-none border border-[#141414] font-bold"
                      >
                        <option>Person</option>
                        <option>Organization</option>
                        <option>Concept</option>
                        <option>Event</option>
                        <option>Place</option>
                      </select>
                    </div>

                    <div className="pt-4 border-t border-[#141414]/10">
                      <label className="text-[9px] uppercase font-bold opacity-50 block mb-3 tracking-widest">Add Connection</label>
                      <div className="space-y-2">
                        <select id="targetSelect" className="w-full border border-[#141414] p-1.5 text-[10px] outline-none font-medium">
                          <option value="">Select target node...</option>
                          {graphData.nodes.filter(n => n.id !== selectedNode.id).map(n => (
                            <option key={n.id} value={n.id}>{n.label}</option>
                          ))}
                        </select>
                        <input id="relationLabel" placeholder="e.g. associates with" className="w-full border-b border-[#141414] py-1 text-[11px] outline-none italic" />
                        <button 
                          onClick={() => {
                            const target = (document.getElementById('targetSelect') as HTMLSelectElement).value;
                            const label = (document.getElementById('relationLabel') as HTMLInputElement).value;
                            if (target && label) addEdge(selectedNode.id, target, label);
                          }}
                          className="w-full bg-[#141414] text-[#E4E3E0] py-2 text-[9px] uppercase font-bold hover:bg-opacity-90 mt-2"
                        >
                          Forge Relation
                        </button>
                      </div>
                    </div>
                    
                    <div className="pt-2">
                      <button 
                        onClick={() => deleteNode(selectedNode.id)}
                        className="w-full border border-red-200 text-red-500 py-2 text-[9px] uppercase font-bold hover:bg-red-50 transition-colors flex items-center justify-center gap-2"
                      >
                        <Trash2 className="w-3 h-3" /> Remove Node
                      </button>
                    </div>
                  </>
                )}

                {selectedEdge && (
                  <div className="space-y-4">
                    <div className="p-3 bg-[#E4E3E0]/30 border border-[#141414]/10">
                      <div className="text-[9px] font-mono opacity-50 uppercase mb-2">Relationship Detail</div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold">{(selectedEdge.source as any).label || selectedEdge.source}</span>
                        <ChevronRight className="w-3 h-3" />
                        <span className="italic">{(selectedEdge.target as any).label || selectedEdge.target}</span>
                      </div>
                    </div>
                    <button 
                      onClick={() => deleteEdge(selectedEdge)}
                      className="w-full border border-red-200 text-red-500 py-2 text-[9px] uppercase font-bold hover:bg-red-50 transition-colors"
                    >
                      Disconnect
                    </button>
                  </div>
                )}
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </main>

      {/* Footer: System Stats */}
      <footer className="h-8 border-t border-[#141414] bg-white flex items-center px-4 justify-between font-mono text-[9px] shrink-0">
        <div className="flex gap-6">
          <span className="opacity-60 uppercase tracking-tighter italic">KNOWLEDGE GRAPH ENGINE V1</span>
          <span className="hidden sm:inline">NODES: {graphData.nodes.length}</span>
          <span className="hidden sm:inline uppercase">MODALITY: MULTIMODAL</span>
        </div>
        <div className="flex items-center gap-2 italic">
          <span className="uppercase font-bold tracking-widest text-[#141414]/40">Production Sync Ready</span>
          <div className="w-2 h-2 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]"></div>
        </div>
      </footer>
    </div>
  );
}
