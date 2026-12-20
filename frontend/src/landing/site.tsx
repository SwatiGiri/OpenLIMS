import { useState, type ReactNode } from 'react'

import {
  ArrowDown,
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Menu,
  X,
  Maximize2,
  GitFork,
  ChartNoAxesCombined,
  Rows3,
  History,
  Workflow,
  ChartColumn,
  Check,
  Copy,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { Button } from '../system/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '../system/ui/dialog'
import { Brand } from '../Brand'
import { Contours, Rack } from './Art'
import './site.css'

const repo = 'https://github.com/SwatiGiri/OpenLIMS'
const app = 'https://app.openlims.dev'

const screens = [
  {
    id: 'performance',
    icon: ChartNoAxesCombined,
    label: 'Lab performance',
    title: 'How is the lab doing?',
    text: 'Compare turnaround times and completion rates with the previous period. Open the underlying samples to see what changed.',
    alt: 'Manager dashboard with thirty days of sample receipts and a breakdown by workflow.',
  },
  {
    id: 'worklist',
    icon: Rows3,
    label: 'Worklist',
    title: 'What needs attention?',
    text: 'Filter by workflow or current step, then open a sample without losing the rest of the queue. Related samples can move together as a batch.',
    alt: 'Worklist of synthetic samples with status, workflow, container and receipt date.',
  },
  {
    id: 'record',
    icon: History,
    label: 'Sample history',
    title: 'Who handled this sample?',
    text: 'Follow a record from receipt through review. Each entry keeps its time, operator, notes and any equipment or reagent lot used.',
    alt: 'Activity panel showing four events for a single sample and its linked instrument and lot.',
  },
  {
    id: 'workflow',
    icon: Workflow,
    label: 'Workflows',
    title: 'Where can it go next?',
    text: 'Inspect each route through a workflow, including the path back for corrections. Publishing a revision leaves earlier samples on their original version.',
    alt: 'Custody review diagram with branches for review, acceptance and rejection.',
  },
  {
    id: 'overview',
    icon: ChartColumn,
    label: 'System overview',
    title: 'What changed today?',
    text: 'Administrators can follow a day’s activity into the sample audit log, check published workflows and manage access.',
    alt: 'Administrator view of receipts, assignments, transitions and recent sample activity.',
  },
]
type Screen = (typeof screens)[number]

function Header() {
  const [open, set] = useState(false)
  return (
    <header>
      <div className="wrap mast">
        <a href="#top" aria-label="OpenLIMS home">
          <Brand />
        </a>
        <nav
          className={open ? 'expanded' : ''}
          aria-label="Main"
          onClick={() => set(false)}
        >
          <a href="#tour">Product tour</a>
          <a href="#project">The project</a>
          <a href="#deploy">Deployment</a>
          <a href={repo}>
            GitHub <ArrowUpRight />
          </a>
        </nav>
        <Button asChild className="open">
          <a href={app}>
            Open app <ArrowUpRight />
          </a>
        </Button>
        <Button
          className="hamburger"
          size="icon"
          variant="ghost"
          aria-expanded={open}
          aria-label="Toggle navigation"
          onClick={() => set(!open)}
        >
          {open ? <X /> : <Menu />}
        </Button>
      </div>
    </header>
  )
}

function Photo({ screen }: { screen: Screen }) {
  const [zoom, set] = useState(false)
  const img = (
    <img
      width="2088"
      height="1326"
      src={'/media/' + screen.id + '.png'}
      alt={screen.alt}
    />
  )
  return (
    <Dialog onOpenChange={() => set(false)}>
      <DialogTrigger className="shot" aria-label={'Enlarge ' + screen.label}>
        {img}
        <span>
          <Maximize2 size={17} />
        </span>
      </DialogTrigger>
      <DialogContent className="viewer">
        <div className="flex gap-3 items-center">
          <DialogTitle>{screen.label}</DialogTitle>
          <Button
            size="icon"
            variant="ghost"
            aria-label={zoom ? 'Zoom out' : 'Zoom in'}
            onClick={() => set(!zoom)}
          >
            {zoom ? <ZoomOut /> : <ZoomIn />}
          </Button>
        </div>
        <DialogDescription>
          {screen.text} All records shown are synthetic.
        </DialogDescription>
        <div
          ref={(node) => {
            if (node && zoom && screen.id === 'record')
              node.scrollLeft = node.scrollWidth
          }}
          className={zoom ? 'zoomed image-scroll' : 'image-scroll'}
        >
          {img}
        </div>
      </DialogContent>
    </Dialog>
  )
}
function Options({
  index,
  choose,
  items = screens,
}: {
  index: number
  choose: (i: number) => void
  items?: Screen[]
}) {
  return (
    <div role="group" aria-label="Select a screenshot" className="options">
      {items.map(({ label, icon: Icon }, i) => (
        <Button
          variant="ghost"
          key={label}
          aria-pressed={index === i}
          onClick={() => choose(i)}
        >
          <Icon />
          {label}
        </Button>
      ))}
    </div>
  )
}
function Controls({
  index,
  choose,
}: {
  index: number
  choose: (i: number) => void
}) {
  return (
    <div className="stepper">
      <Button
        variant="outline"
        size="icon"
        aria-label="Previous screen"
        onClick={() => choose((index + screens.length - 1) % screens.length)}
      >
        <ArrowLeft />
      </Button>
      <span>0{index + 1} / 05</span>
      <Button
        variant="outline"
        size="icon"
        aria-label="Next screen"
        onClick={() => choose((index + 1) % screens.length)}
      >
        <ArrowRight />
      </Button>
    </div>
  )
}
function Source({ children }: { children: ReactNode }) {
  return (
    <Button asChild variant="outline" className="action">
      <a href={repo}>
        <GitFork />
        {children}
      </a>
    </Button>
  )
}
function Daylight() {
  const [index, choose] = useState(0)
  return (
    <section className="daylight">
      <div className="sky">
        <Contours />
      </div>
      <div className="intro wrap">
        <h1>
          Sample tracking, end to end<span>.</span>
        </h1>
        <p>
          OpenLIMS is a laboratory information management system built as a
          learning project. See how a lab tracks samples, reviews work and keeps
          a record of every handoff.
        </p>
        <div className="actions">
          <Button asChild className="action">
            <a href="#tour">
              Explore the workspace <ArrowDown />
            </a>
          </Button>
          <Source>View source</Source>
        </div>
      </div>
      <div className="wrap gallery" id="tour">
        <Options index={index} choose={choose} />
        <div className="frame">
          <Photo screen={screens[index]} />
        </div>
        <div className="caption">
          <p aria-live="polite">{screens[index].text}</p>
          <Controls index={index} choose={choose} />
        </div>
      </div>
    </section>
  )
}

function Journal() {
  const [index, choose] = useState(0)
  const ordered = [screens[1], screens[2], screens[3], screens[0], screens[4]]
  return (
    <div className="wrap">
      <section className="spread">
        <div>
          <div className="kicker">OpenLIMS &nbsp; / &nbsp; Project notes</div>
          <h1>
            What happens to a sample <em>after it arrives?</em>
          </h1>
          <p>
            Who received it? Which instrument did they use? OpenLIMS explores
            how a lab can keep the answers with the sample, even when the
            workflow changes.
          </p>
          <a className="under" href="#tour">
            Follow the record <ArrowDown />
          </a>
        </div>
        <figure>
          <Rack />
          <figcaption>
            Fig. 01 &nbsp; / &nbsp; Sample rack, twelve positions
          </figcaption>
        </figure>
      </section>
      <section id="tour" className="folio">
        <div className="gutter">
          <div className="kicker">Inside the application</div>
          <h2>{ordered[index].title}</h2>
          <p aria-live="polite">{ordered[index].text}</p>
          <Controls index={index} choose={choose} />
        </div>
        <div>
          <Photo screen={ordered[index]} />
          <figcaption>
            Fig. 0{index + 2} &nbsp; / &nbsp; {ordered[index].label} · Synthetic
            records
          </figcaption>
        </div>
      </section>
    </div>
  )
}
function Walkthrough() {
  const [index, choose] = useState(0)
  const ordered = [screens[4], ...screens.slice(0, 4)]
  return (
    <section className="walk" id="tour">
      <div className="wrap">
        <div className="walk-lead">
          <h1>Inside OpenLIMS</h1>
          <p>
            Explore a lab information system through the eyes of an
            administrator, a lab manager and an operator. All five views use
            synthetic data.
          </p>
        </div>
        <div className="stage">
          <div className="rail">
            <Options items={ordered} index={index} choose={choose} />
            <div className="aside-copy" aria-live="polite">
              <h2>{ordered[index].title}</h2>
              <p>{ordered[index].text}</p>
            </div>
            <Controls index={index} choose={choose} />
          </div>
          <Photo screen={ordered[index]} />
        </div>
      </div>
    </section>
  )
}
const command =
  'git clone ' + repo + '.git\ncd OpenLIMS\ndocker compose up --build'
function Terminal() {
  const [state, set] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      set('Copied')
    } catch {
      set('Select the text to copy')
    }
    setTimeout(() => set(''), 3000)
  }
  return (
    <div className="terminal">
      <div>
        Local setup
        <Button
          size="sm"
          onClick={copy}
          variant="ghost"
          aria-label="Copy setup commands"
        >
          {state === 'Copied' ? <Check /> : <Copy />}
          <span aria-live="polite">{state || 'Copy'}</span>
        </Button>
      </div>
      <pre>
        <code>{command}</code>
      </pre>
      <p>
        With Docker running, open{' '}
        <a href="http://localhost:5173">localhost:5173</a> and use a{' '}
        <a href={repo + '#readme'}>demo account</a>.
      </p>
    </div>
  )
}
function Story() {
  return (
    <>
      <section id="project" className="wrap essay">
        <div>
          <div className="kicker">The project</div>
          <h2>How much can a record tell you?</h2>
          <figure className="example">
            <Photo screen={screens[3]} />
            <figcaption>
              Custody review · A second reviewer can return a record for another
              inventory check.
            </figcaption>
          </figure>
        </div>
        <div className="prose">
          <p>
            I started OpenLIMS to learn how to build a laboratory information
            management system from scratch. I wanted to be able to open a sample
            six months later and see exactly what happened, even if I’d never
            set foot in that lab.
          </p>
          <p>
            A lab operator needs the next step. A manager needs to see where
            work is building up. Both should be able to trace what they see back
            to the same record.
          </p>
          <h3>Where could AI help?</h3>
          <p>
            “If the reviewer spots a mismatch, send the sample back for another
            inventory check.” OpenLIMS explores whether an AI assistant can turn
            instructions like this into a useful first draft. An administrator
            can inspect the diagram, test different paths and decide whether to
            publish.
          </p>
          <p>
            The assistant sends prompts and drafts to OpenRouter. Keep patient
            details and sample IDs out of both. You can also build workflows in
            the JSON editor without an AI provider.
          </p>
          <a className="under" href={repo + '#author-a-workflow-as-an-admin'}>
            Read about workflow design <ArrowUpRight />
          </a>
        </div>
      </section>
      <section id="deploy" className="deploy">
        <div className="wrap run">
          <div>
            <div className="kicker">Deployment</div>
            <h2>Run it yourself.</h2>
            <p>
              Docker Compose starts the React app, FastAPI service and
              PostgreSQL database with a small set of synthetic records.
            </p>
            <h3>Infrastructure as code on AWS</h3>
            <p>
              The AWS CDK project defines a static site on S3 and CloudFront, a
              containerized API on ECS Fargate and PostgreSQL on RDS. The setup
              guide covers AWS credentials, DNS, certificates and releases
              through GitHub Actions.
            </p>
            <a className="under" href={repo + '/blob/main/infra/README.md'}>
              AWS deployment guide <ArrowUpRight />
            </a>
          </div>
          <Terminal />
        </div>
      </section>
    </>
  )
}
export function Site({ variant }: { variant?: string | null }) {
  const journal = variant === 'journal',
    tour = variant === 'tour'
  return (
    <div id="top" className={journal ? 'journal' : tour ? 'tour' : 'classic'}>
      <Header />
      <main>
        {journal ? <Journal /> : tour ? <Walkthrough /> : <Daylight />}
        <Story />
      </main>
      <footer className="wrap">
        <a href="#top">
          <Brand />
        </a>
        <span>Independent learning project · Screens use synthetic data</span>
        <a href={repo}>
          GitHub <ArrowUpRight />
        </a>
        <a href={app}>
          Open app <ArrowUpRight />
        </a>
      </footer>
    </div>
  )
}
