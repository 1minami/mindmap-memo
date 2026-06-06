import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ReactFlow,
  Controls,
  Background,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  Handle,
  Position,
  Panel,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './index.css';

const STORAGE_PREFIX = 'mindmap_memo_';
const generateId = () => `node_${Date.now()}`;

// ── localStorage helpers ──
const storage = {
  getMaps: () => {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}maps`);
    return raw ? JSON.parse(raw) : [{ id: 'default', name: 'Default Map' }];
  },
  saveMaps: (maps) => {
    localStorage.setItem(`${STORAGE_PREFIX}maps`, JSON.stringify(maps));
  },
  getNodes: (mapId) => {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}nodes_${mapId}`);
    return raw ? JSON.parse(raw) : [];
  },
  saveNodes: (mapId, nodes) => {
    const serializable = nodes.map(n => ({
      id: n.id,
      type: n.type,
      position: n.position,
      data: { label: n.data.label || '', isFolded: n.data.isFolded, isSelfHidden: n.data.isSelfHidden }
    }));
    localStorage.setItem(`${STORAGE_PREFIX}nodes_${mapId}`, JSON.stringify(serializable));
  },
  getEdges: (mapId) => {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}edges_${mapId}`);
    return raw ? JSON.parse(raw) : [];
  },
  saveEdges: (mapId, edges) => {
    const serializable = edges.map(e => ({
      id: e.id, source: e.source, target: e.target
    }));
    localStorage.setItem(`${STORAGE_PREFIX}edges_${mapId}`, JSON.stringify(serializable));
  },
  deleteMap: (mapId) => {
    localStorage.removeItem(`${STORAGE_PREFIX}nodes_${mapId}`);
    localStorage.removeItem(`${STORAGE_PREFIX}edges_${mapId}`);
  }
};

const CustomEdge = ({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, markerEnd, data, selected }) => {
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetPosition,
    targetX,
    targetY,
  });

  return (
    <>
      <BaseEdge path={edgePath} markerEnd={markerEnd} style={style} />
      {selected && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
            className="nodrag nopan"
          >
            <button
              className="edge-delete-btn"
              onClick={(event) => {
                event.stopPropagation();
                if(data && data.onDelete) data.onDelete(id);
              }}
              title="Delete Connection"
            >
              ×
            </button>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};

const CustomNode = ({ id, data, selected }) => {
  const editableRef = useRef(null);

  useEffect(() => {
    if (editableRef.current && document.activeElement !== editableRef.current) {
      editableRef.current.innerText = data.label || '';
    }
  }, [data.label]);

  const onInput = (evt) => {
    if (data.onChange) {
      data.onChange(id, evt.currentTarget.innerText);
    }
  };

  const onPaste = (e) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, text);
  };

  return (
    <div className={`custom-node ${selected ? 'selected' : ''}`}>
      <div className="custom-drag-handle" title="Drag to move this node and all of its connected branches"></div>
      <Handle type="target" position={Position.Top} className="custom-handle" />
      
      {data.onDelete && (
        <button className="delete-btn nodrag" onClick={(e) => { e.preventDefault(); e.stopPropagation(); data.onDelete(id); }} title="Delete Node">✕</button>
      )}

      {data.onHideSelf && !data.isRoot && (
        <button className="hide-self-btn nodrag" onClick={(e) => { e.preventDefault(); e.stopPropagation(); data.onHideSelf(id); }} title="Hide inside parent">▲</button>
      )}

      {data.onAddChild && (
        <button className="add-child-btn nodrag" onClick={(e) => { e.preventDefault(); e.stopPropagation(); data.onAddChild(id); }} title="Add Child Node">+</button>
      )}

      {data.onToggleFold && data.hasChildren && (
        <button className={`fold-btn nodrag ${data.isFolded ? 'folded' : ''}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); data.onToggleFold(id); }} title="Fold/Unfold Branch">
          {data.isFolded ? '⊞' : '⊟'}
        </button>
      )}

      {data.hiddenChildrenCount > 0 && (
        <button className="unhide-children-btn nodrag" onClick={(e) => { e.preventDefault(); e.stopPropagation(); data.onUnhideChildren(id); }} title={`Unhide ${data.hiddenChildrenCount} child(ren)`}>
          👁 {data.hiddenChildrenCount}
        </button>
      )}

      <div
        ref={editableRef}
        className="node-input nodrag"
        contentEditable
        suppressContentEditableWarning
        onInput={onInput}
        onPaste={onPaste}
      />
      
      <Handle type="source" position={Position.Bottom} className="custom-handle" />
    </div>
  );
};

const edgeTypes = { custom: CustomEdge };
const nodeTypes = { custom: CustomNode };

const computeVisibility = (nodesList, edgesList) => {
  const hiddenIds = new Set();
  const traverse = (nodeId, parentHidden) => {
    const node = nodesList.find(n => n.id === nodeId);
    if (!node) return;
    
    const isNodeHidden = parentHidden || !!node?.data?.isSelfHidden;
    if (isNodeHidden) hiddenIds.add(nodeId);
    
    const children = edgesList.filter(e => e.source === nodeId).map(e => e.target);
    children.forEach(childId => {
      traverse(childId, isNodeHidden || !!node?.data?.isFolded);
    });
  };
  
  const childNodeIds = new Set(edgesList.map(e => e.target));
  const rootNodes = nodesList.filter(n => !childNodeIds.has(n.id));
  rootNodes.forEach(root => traverse(root.id, false));

  return nodesList.map(n => {
    const hasChildren = edgesList.some(e => e.source === n.id);
    const hiddenChildrenCount = edgesList.filter(e => e.source === n.id)
      .map(e => nodesList.find(child => child.id === e.target))
      .filter(child => child && child.data && child.data.isSelfHidden).length;

    return {
      ...n,
      hidden: hiddenIds.has(n.id),
      data: {
        ...n.data,
        isRoot: !childNodeIds.has(n.id),
        hasChildren,
        hiddenChildrenCount
      }
    };
  });
};

function App() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [maps, setMaps] = useState([]);
  const [currentMap, setCurrentMap] = useState('default');
  const [newMapName, setNewMapName] = useState('');
  const [wheelMode, setWheelMode] = useState('zoom');

  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  
  const nodesRef = useRef([]);
  const edgesRef = useRef([]);
  
  useEffect(() => { nodesRef.current = nodes; }, [nodes]);
  useEffect(() => { edgesRef.current = edges; }, [edges]);

  const saveTimeoutRef = useRef({});

  const loadMaps = () => {
    setMaps(storage.getMaps());
  };

  useEffect(() => {
    loadMaps();
  }, []);

  // Debounced save: persist all nodes for the current map
  const debouncedSaveNode = useCallback((_node, mapId) => {
    if (saveTimeoutRef.current['__graph__']) {
      clearTimeout(saveTimeoutRef.current['__graph__']);
    }
    saveTimeoutRef.current['__graph__'] = setTimeout(() => {
      storage.saveNodes(mapId, nodesRef.current);
      storage.saveEdges(mapId, edgesRef.current);
    }, 500);
  }, []);

  const handleHideSelf = useCallback((id) => {
    setNodes(nds => {
      const currentEdges = edgesRef.current;
      const newNodes = nds.map(n => {
        if (n.id === id) {
          return { ...n, data: { ...n.data, isSelfHidden: true } };
        }
        return n;
      });
      const result = computeVisibility(newNodes, currentEdges);
      debouncedSaveNode(null, currentMap);
      return result;
    });
  }, [currentMap, debouncedSaveNode]);

  const handleUnhideChildren = useCallback((parentId) => {
    setNodes(nds => {
      const currentEdges = edgesRef.current;
      const childrenIds = currentEdges.filter(e => e.source === parentId).map(e => e.target);
      const newNodes = nds.map(n => {
        if (childrenIds.includes(n.id) && n.data.isSelfHidden) {
          return { ...n, data: { ...n.data, isSelfHidden: false } };
        }
        return n;
      });
      const result = computeVisibility(newNodes, currentEdges);
      debouncedSaveNode(null, currentMap);
      return result;
    });
  }, [currentMap, debouncedSaveNode]);

  const handleFoldToggle = useCallback((id) => {
    setNodes(nds => {
      const currentEdges = edgesRef.current;
      let nodeToToggle = nds.find(n => n.id === id);
      if(!nodeToToggle) return nds;
      
      const newFolded = !nodeToToggle.data.isFolded;
      const newNodes = nds.map(n => {
        if (n.id === id) {
          return { ...n, data: { ...n.data, isFolded: newFolded } };
        }
        return n;
      });
      const result = computeVisibility(newNodes, currentEdges);
      debouncedSaveNode(null, currentMap);
      return result;
    });
  }, [currentMap, debouncedSaveNode]);

  const handleNodeDataChange = useCallback((id, newLabel) => {
    setNodes((nds) => {
      const result = nds.map((node) => {
        if (node.id === id) {
          return { ...node, data: { ...node.data, label: newLabel } };
        }
        return node;
      });
      debouncedSaveNode(null, currentMap);
      return result;
    });
  }, [currentMap, debouncedSaveNode]);

  const handleNodeDelete = useCallback((id) => {
    setEdges((eds) => eds.filter((e) => e.source !== id && e.target !== id));
    setNodes((nds) => {
      const nextNodes = nds.filter((n) => n.id !== id);
      const nextEdges = edgesRef.current.filter((e) => e.source !== id && e.target !== id);
      const result = computeVisibility(nextNodes, nextEdges);
      debouncedSaveNode(null, currentMap);
      return result;
    });
  }, [currentMap, debouncedSaveNode]);

  const handleEdgeDelete = useCallback((edgeId) => {
    setEdges(eds => {
      const nextEdges = eds.filter(e => e.id !== edgeId);
      setNodes(nds => {
        const result = computeVisibility(nds, nextEdges);
        debouncedSaveNode(null, currentMap);
        return result;
      });
      return nextEdges;
    });
  }, [currentMap, debouncedSaveNode]);

  const handleAddChild = useCallback((parentId) => {
    setNodes(nds => {
      const currentEdges = edgesRef.current;
      const parent = nds.find(n => n.id === parentId);
      if (!parent) return nds;
      
      const existingChildrenEdges = currentEdges.filter(e => e.source === parentId);
      const existingChildrenIds = existingChildrenEdges.map(e => e.target);
      const childrenNodes = nds.filter(n => existingChildrenIds.includes(n.id));
      
      let nextX = parent.position.x;
      if (childrenNodes.length > 0) {
        const maxX = Math.max(...childrenNodes.map(n => n.position.x));
        nextX = maxX + 220;
      }
      
      const newNodeId = generateId();
      const newNode = {
        id: newNodeId,
        type: 'custom',
        position: { x: nextX, y: parent.position.y + 120 },
        dragHandle: '.custom-drag-handle',
        data: { 
          label: '', 
          isFolded: false,
          isSelfHidden: false,
          onChange: handleNodeDataChange, 
          onDelete: handleNodeDelete,
          onAddChild: handleAddChild,
          onToggleFold: handleFoldToggle,
          onHideSelf: handleHideSelf,
          onUnhideChildren: handleUnhideChildren
        }
      };
      
      const newEdge = { 
        id: `e_${parentId}_${newNodeId}`, 
        type: 'custom', 
        source: parentId, 
        target: newNodeId, 
        data: { onDelete: handleEdgeDelete }
      };

      let upcomingEdges = currentEdges.concat(newEdge);
      setEdges(upcomingEdges);

      const mappedNodes = nds.map(n => {
        if(n.id === parentId && n.data.isFolded) {
          return {...n, data: {...n.data, isFolded: false}};
        }
        return n;
      }).concat(newNode);

      const result = computeVisibility(mappedNodes, upcomingEdges);
      debouncedSaveNode(null, currentMap);
      return result;
    });
  }, [currentMap, debouncedSaveNode, handleNodeDataChange, handleNodeDelete, handleFoldToggle, handleHideSelf, handleUnhideChildren, handleEdgeDelete]);

  const loadGraph = useCallback((mapId) => {
    const rawNodes = storage.getNodes(mapId);
    const rawEdges = storage.getEdges(mapId);
    
    let mappedEdges = rawEdges.map(e => ({
      ...e,
      type: 'custom',
      data: { onDelete: handleEdgeDelete },
      selected: false
    }));

    let mappedNodes = rawNodes.map(n => ({
      id: n.id,
      type: n.type || 'custom',
      position: n.position,
      dragHandle: '.custom-drag-handle',
      data: {
        ...n.data,
        onChange: handleNodeDataChange,
        onDelete: handleNodeDelete,
        onAddChild: handleAddChild,
        onToggleFold: handleFoldToggle,
        onHideSelf: handleHideSelf,
        onUnhideChildren: handleUnhideChildren
      }
    }));
    
    mappedNodes = computeVisibility(mappedNodes, mappedEdges);
    setNodes(mappedNodes);
    setEdges(mappedEdges);
  }, [handleAddChild, handleNodeDataChange, handleNodeDelete, handleFoldToggle, handleHideSelf, handleUnhideChildren, handleEdgeDelete]);

  useEffect(() => {
    loadGraph(currentMap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMap]);

  const onNodesChange = useCallback(
    (changes) => {
      setNodes((nds) => {
        const currentEdges = edgesRef.current;
        const dragChanges = changes.filter(c => c.type === 'position' && c.position && c.dragging);
        let nextNodes = applyNodeChanges(changes, nds);

        const getDescendants = (parentId) => {
          const children = currentEdges.filter(e => e.source === parentId).map(e => e.target);
          return children.reduce((acc, child) => {
            return [...acc, child, ...getDescendants(child)];
          }, []);
        };

        if (dragChanges.length > 0) {
          dragChanges.forEach(drag => {
            const original = nds.find(n => n.id === drag.id);
            if (!original || !drag.position) return;
            
            const dx = drag.position.x - original.position.x;
            const dy = drag.position.y - original.position.y;
            
            if (dx === 0 && dy === 0) return;

            const descendants = getDescendants(drag.id);
            const explicitlyDragged = dragChanges.map(c => c.id);

            nextNodes = nextNodes.map(n => {
              if (descendants.includes(n.id) && !explicitlyDragged.includes(n.id)) {
                return {
                  ...n,
                  position: { x: n.position.x + dx, y: n.position.y + dy }
                };
              }
              return n;
            });
          });
        }

        const stoppedDraggingIds = changes.filter(c => c.type === 'position' && c.dragging === false).map(c => c.id);
        if (stoppedDraggingIds.length > 0) {
          debouncedSaveNode(null, currentMap);
        }

        const purePositionChanges = changes.filter(c => c.type === 'position' && !('dragging' in c));
        if(purePositionChanges.length > 0) {
          debouncedSaveNode(null, currentMap);
        }

        return computeVisibility(nextNodes, currentEdges);
      });
    },
    [currentMap, debouncedSaveNode]
  );

  const onEdgesChange = useCallback(
    (changes) => {
      setEdges((eds) => {
        const result = applyEdgeChanges(changes, eds);
        const removes = changes.filter(c => c.type === 'remove');
        if (removes.length > 0) {
          setNodes(currentNodes => computeVisibility(currentNodes, result));
          debouncedSaveNode(null, currentMap);
        }
        return result;
      });
    },
    [currentMap, debouncedSaveNode]
  );

  const onConnect = useCallback(
    (params) => setEdges((eds) => {
      const newEdge = { id: `e_${params.source}_${params.target}`, type: 'custom', data: { onDelete: handleEdgeDelete }, ...params };
      const newEdges = addEdge(newEdge, eds);
      setNodes(currentNodes => computeVisibility(currentNodes, newEdges));
      debouncedSaveNode(null, currentMap);
      return newEdges;
    }),
    [currentMap, handleEdgeDelete, debouncedSaveNode]
  );

  const addNode = () => {
    const newNode = {
      id: generateId(),
      type: 'custom',
      position: { x: window.innerWidth / 2 - 75, y: window.innerHeight / 2 - 25 },
      dragHandle: '.custom-drag-handle',
      data: { 
        label: '', 
        isFolded: false,
        isSelfHidden: false,
        onChange: handleNodeDataChange, 
        onDelete: handleNodeDelete, 
        onAddChild: handleAddChild, 
        onToggleFold: handleFoldToggle,
        onHideSelf: handleHideSelf,
        onUnhideChildren: handleUnhideChildren
      }
    };
    setNodes((nds) => computeVisibility(nds.concat(newNode), edgesRef.current));
    debouncedSaveNode(null, currentMap);
  };

  const handleCreateMap = () => {
    if (!newMapName.trim()) return;
    const newMapId = `map_${Date.now()}`;
    const currentMaps = storage.getMaps();
    const updatedMaps = [...currentMaps, { id: newMapId, name: newMapName }];
    storage.saveMaps(updatedMaps);
    setNewMapName('');
    loadMaps();
    setCurrentMap(newMapId);
  };

  const handleDeleteMap = () => {
    if(currentMap === 'default') {
      alert("Cannot delete default map.");
      return;
    }
    if(window.confirm('Are you sure you want to delete this map? All nodes will be lost.')) {
      storage.deleteMap(currentMap);
      const currentMaps = storage.getMaps().filter(m => m.id !== currentMap);
      storage.saveMaps(currentMaps);
      loadMaps();
      setCurrentMap('default');
    }
  };

  // ── Export / Import for data portability ──
  const handleExportData = () => {
    const allData = {};
    const mapList = storage.getMaps();
    allData.maps = mapList;
    mapList.forEach(m => {
      allData[`nodes_${m.id}`] = storage.getNodes(m.id);
      allData[`edges_${m.id}`] = storage.getEdges(m.id);
    });
    const blob = new Blob([JSON.stringify(allData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mindmap_backup_${new Date().toISOString().slice(0,10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportData = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const data = JSON.parse(ev.target.result);
          if (data.maps) {
            storage.saveMaps(data.maps);
            data.maps.forEach(m => {
              if (data[`nodes_${m.id}`]) {
                localStorage.setItem(`${STORAGE_PREFIX}nodes_${m.id}`, JSON.stringify(data[`nodes_${m.id}`]));
              }
              if (data[`edges_${m.id}`]) {
                localStorage.setItem(`${STORAGE_PREFIX}edges_${m.id}`, JSON.stringify(data[`edges_${m.id}`]));
              }
            });
            loadMaps();
            setCurrentMap('default');
            loadGraph('default');
            alert('Import successful!');
          }
        } catch (err) {
          alert('Import failed: invalid file format');
          console.error(err);
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  return (
    <div style={{ display: 'flex', width: '100vw', height: '100vh', background: '#0d1117' }}>
      {isSidebarOpen ? (
        <div className="sidebar">
          <div className="sidebar-header">
            <h2>Mindmap Memo</h2>
            <button className="toggle-btn" onClick={() => setIsSidebarOpen(false)} title="Collapse Menu">◀</button>
          </div>
          <select value={currentMap} onChange={(e) => setCurrentMap(e.target.value)}>
            {maps.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <div className="sidebar-input-group">
            <input 
              placeholder="New Map Name" 
              value={newMapName} 
              onChange={(e) => setNewMapName(e.target.value)} 
            />
            <button className="btn-primary" onClick={handleCreateMap}>Add</button>
          </div>

          <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ fontSize: '12px', color: '#8b949e', fontWeight: 'bold' }}>マウスホイール操作</div>
            <div style={{ display: 'flex', gap: '4px', background: '#0d1117', padding: '4px', borderRadius: '6px', border: '1px solid #30363d' }}>
              <button 
                onClick={() => setWheelMode('zoom')} 
                style={{
                  flex: 1,
                  background: wheelMode === 'zoom' ? '#238636' : 'transparent',
                  color: wheelMode === 'zoom' ? 'white' : '#8b949e',
                  border: 'none',
                  padding: '6px 0',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                  fontSize: '12px',
                  transition: 'all 0.2s'
                }}>
                拡大/縮小
              </button>
              <button 
                onClick={() => setWheelMode('pan')} 
                style={{
                  flex: 1,
                  background: wheelMode === 'pan' ? '#238636' : 'transparent',
                  color: wheelMode === 'pan' ? 'white' : '#8b949e',
                  border: 'none',
                  padding: '6px 0',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                  fontSize: '12px',
                  transition: 'all 0.2s'
                }}>
                画面移動
              </button>
            </div>
          </div>

          <div style={{ marginTop: '10px', display: 'flex', gap: '6px' }}>
            <button className="btn-secondary" onClick={handleExportData} title="Export all data as JSON">📤 Export</button>
            <button className="btn-secondary" onClick={handleImportData} title="Import data from JSON file">📥 Import</button>
          </div>

          <button className="btn-danger" style={{marginTop: 'auto'}} onClick={handleDeleteMap}>
            Delete Current Map
          </button>
        </div>
      ) : (
        <div className="sidebar-collapsed">
          <button className="toggle-btn" onClick={() => setIsSidebarOpen(true)} title="Expand Menu" style={{marginBottom: '20px'}}>▶</button>
          <div style={{writingMode: 'vertical-rl', color: 'rgba(255,255,255,0.3)', userSelect: 'none', letterSpacing: '2px', fontSize: '12px'}}>
            Mindmap Memo
          </div>
        </div>
      )}

      <div style={{ flex: 1, position: 'relative' }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          colorMode="dark"
          panOnDrag={true}
          panOnScroll={wheelMode === 'pan'}
          zoomOnScroll={wheelMode === 'zoom'}
        >
          <Background color="#2a303c" gap={20} />
          <Controls />

          <Panel position="bottom-right">
            <button 
              onClick={addNode}
              title="Add New Root Node"
              style={{
                width: '56px',
                height: '56px',
                fontSize: '28px',
                fontWeight: 'bold',
                borderRadius: '50%',
                background: '#58a6ff',
                color: '#0d1117',
                border: 'none',
                cursor: 'pointer',
                boxShadow: '0 4px 8px rgba(0,0,0,0.4)',
                margin: '20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'transform 0.2s, background 0.2s'
              }}
              onMouseOver={(e) => { e.target.style.background = '#79c0ff'; e.target.style.transform = 'scale(1.1)'; }}
              onMouseOut={(e) => { e.target.style.background = '#58a6ff'; e.target.style.transform = 'scale(1)'; }}
            >
              +
            </button>
          </Panel>
        </ReactFlow>
      </div>
    </div>
  );
}

export default App;
