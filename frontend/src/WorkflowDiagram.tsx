import { graphlib, layout } from '@dagrejs/dagre'
import { Background, BaseEdge, Controls, Handle, MarkerType, Position, ReactFlow, useReactFlow } from '@xyflow/react'
import type { Edge, EdgeProps, Node, NodeProps, XYPosition } from '@xyflow/react'
import { useEffect, useMemo, useRef } from 'react'
import type { Workflow } from './api'
import '@xyflow/react/dist/style.css'
import './WorkflowDiagram.css'

type DiagramStep = Pick<Workflow['steps'][string], 'label' | 'status' | 'next'>
type DiagramDefinition = { initial_step: string; steps: Record<string, DiagramStep> }
type StateNode = Node<{ label: string; status: DiagramStep['status']; initial: boolean; active?: boolean }, 'workflowState'>
type Transition = Edge<{ points: XYPosition[] }, 'workflowTransition'>

const NODE_WIDTH = 154
const NODE_HEIGHT = 66
const fitOptions = { padding: 23, maxZoom: 1.15 }
const arrow = { type: MarkerType.ArrowClosed, width: 16, height: 16 }

function WorkflowState({ data }: NodeProps<StateNode>) {
  return (
    <div className={`statechart-node statechart-${data.status}${data.initial ? ' statechart-start' : ''}${data.active ? ' statechart-current' : ''}`} title={data.label}>
      <Handle type="target" position={Position.Left} className="statechart-handle" />
      <strong>{data.label}</strong>
      {data.initial && <span>Start</span>}
      {data.status === 'completed' && data.label.trim().toLowerCase() !== 'completed' && <span>Completed</span>}
      {data.status === 'failed' && data.label.trim().toLowerCase() !== 'failed' && <span>Failed</span>}
      <Handle type="source" position={Position.Right} className="statechart-handle" />
    </div>
  )
}

function WorkflowTransition({ id, data, markerEnd }: EdgeProps<Transition>) {
  const path = data?.points.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'} ${x},${y}`).join(' ')
  return path ? <BaseEdge id={id} path={path} markerEnd={markerEnd} className="statechart-edge" /> : null
}

const nodeTypes = { workflowState: WorkflowState }
const edgeTypes = { workflowTransition: WorkflowTransition }

function layoutDiagram({ initial_step, steps }: DiagramDefinition) {
  const graph = new graphlib.Graph({ multigraph: true })
    .setGraph({ rankdir: 'LR', ranksep: 69, nodesep: 34, edgesep: 20, acyclicer: 'greedy' })
    .setDefaultEdgeLabel(() => ({}))
  const orderedSteps = Object.entries(steps).sort(([left], [right]) =>
    Number(right === initial_step) - Number(left === initial_step),
  )
  // Give paths away from Start more weight than rework edges when Dagre breaks cycles.
  const distance = new Map([[initial_step, 0]])
  const reachable = [initial_step]
  for (let index = 0; index < reachable.length; index++) {
    const source = reachable[index]
    for (const target of steps[source].next) {
      if (distance.has(target)) continue
      distance.set(target, distance.get(source)! + 1)
      reachable.push(target)
    }
  }
  for (const [id] of orderedSteps) graph.setNode('state-' + id, { width: NODE_WIDTH, height: NODE_HEIGHT })
  const links = orderedSteps.flatMap(([id, step]) => step.next.map((target, index) => ({
    id: `transition-${id}-${index}`,
    source: 'state-' + id,
    target: 'state-' + target,
    label: `${step.label} to ${steps[target].label}`,
    weight: (distance.get(target) ?? 0) > (distance.get(id) ?? 0) ? 8 : 1,
  })))
  for (const { id, source, target, weight } of links) graph.setEdge(source, target, { weight }, id)
  layout(graph)

  const nodes: StateNode[] = orderedSteps.map(([id, step]) => {
    const nodeId = 'state-' + id
    const { x, y } = graph.node(nodeId)
    const stateLabel = id === initial_step ? `Start at ${step.label}` : `${step.label}, ${step.status}`
    const nextLabels = step.next.map(target => steps[target].label)
    return {
      id: nodeId,
      type: 'workflowState',
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      position: { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 },
      data: { label: step.label, status: step.status, initial: id === initial_step },
      ariaLabel: nextLabels.length ? `${stateLabel}. Next: ${nextLabels.join(', ')}` : stateLabel,
    }
  })
  const edges: Transition[] = links.map(({ id, source, target, label }) => ({
    id, source, target,
    type: 'workflowTransition',
    ariaLabel: label,
    data: { points: graph.edge({ v: source, w: target, name: id }).points },
    markerEnd: arrow,
  }))
  const layoutKey = JSON.stringify([initial_step, links, nodes.map(({ id }) => id)])
  return { nodes, edges, layoutKey }
}

// React Flow fits only on mount. Keep the graph visible when the sidebar
// collapses or a tablet rotates, while respecting manual zoom otherwise.
function FitOnResize() {
  const { fitView } = useReactFlow()
  const anchor = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const container = anchor.current?.closest('.statechart-canvas')
    if (!container) return
    let width = container.clientWidth
    let height = container.clientHeight
    let frame = 0
    const observer = new ResizeObserver(() => {
      if (container.clientWidth === width && container.clientHeight === height) return
      width = container.clientWidth
      height = container.clientHeight
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => void fitView(fitOptions))
    })
    observer.observe(container)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [fitView])
  return <span hidden ref={anchor} />
}

export function WorkflowDiagram({ definition, activeStep }: { definition: DiagramDefinition; activeStep?: string }) {
  const { initial_step, steps } = definition
  const { nodes, edges, layoutKey } = useMemo(() => layoutDiagram({ initial_step, steps }), [initial_step, steps])
  const highlighted = useMemo(() => activeStep ? nodes.map((node) => node.id === 'state-' + activeStep ? {
    ...node,
    ariaLabel: 'Current test state. ' + node.ariaLabel,
    data: { ...node.data, active: true },
  } : node) : nodes, [nodes, activeStep])

  return (
    <div className="statechart-canvas" role="region" aria-label="Workflow state diagram">
      <ReactFlow key={layoutKey}
        nodes={highlighted} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
        fitView fitViewOptions={fitOptions} minZoom={0.05} maxZoom={2}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false}
        zoomOnScroll={false} preventScrolling={false} attributionPosition="bottom-left"
      >
        <FitOnResize />
        <Background color="#c6cfde" gap={18} size={1.2} />
        <Controls position="bottom-right" orientation="horizontal" showInteractive={false} fitViewOptions={fitOptions} />
      </ReactFlow>
    </div>
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseWorkflowDiagram(source: string): { name: string; definition: DiagramDefinition } | null {
  let document: unknown
  try {
    document = JSON.parse(source)
  } catch {
    return null
  }
  if (!isRecord(document) || !isRecord(document.statechart) || !isRecord(document.steps)) return null
  const states = document.statechart.states
  const metadata = document.steps
  if (!isRecord(states)) return null

  const entries = Object.entries(states)
  if (entries.length < 2 || entries.length > 40) return null
  const initialSteps: string[] = []
  const steps: [string, DiagramStep][] = []
  for (const [id, state] of entries) {
    if (!/^[a-z][a-z0-9_-]{0,49}$/.test(id)) return null
    const details = metadata[id]
    if (!isRecord(state) || !Object.hasOwn(metadata, id) || !isRecord(details) || typeof details.label !== 'string') return null
    const status = details.status
    if (status !== 'in-progress' && status !== 'completed' && status !== 'failed') return null
    if ((state.final === true) !== (status !== 'in-progress')) return null
    const transitions = Object.hasOwn(state, 'transitions') ? state.transitions : []
    if (!Array.isArray(transitions) || transitions.length > 40) return null

    const next: string[] = []
    for (const move of transitions) {
      if (!isRecord(move) || typeof move.target !== 'string' || !Object.hasOwn(states, move.target)) return null
      next.push(move.target)
    }
    if (state.initial === true) initialSteps.push(id)
    steps.push([id, { label: details.label, status, next }])
  }
  if (initialSteps.length !== 1) return null
  const name = typeof document.name === 'string' ? document.name : ''
  return { name, definition: { initial_step: initialSteps[0], steps: Object.fromEntries(steps) } }
}
