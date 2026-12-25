import { Download, FlaskConical, Plus, Search, Trash2 } from 'lucide-react'
import { MODULES, STAGE_STYLES, STAGES } from '@/app/modules'
import { ModuleGlyph } from '@/components/ModuleGlyph'
import { Kbd } from '@/components/ui/kbd'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Textarea } from '@/components/ui/textarea'
import { ErrorNotice } from '@/components/ErrorNotice'
import { ApiError } from '@/lib/api-client'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useState } from 'react'
import { Link } from 'react-router'
import { diverging, SERIES, sequential } from '@/components/viz/color'
import { NumberControl, Readout } from '@/components/viz/controls'
import { Equation } from '@/components/viz/Equation'
import { LineChart } from '@/components/viz/LineChart'

// Development-only reference page (route registered only when import.meta.env.DEV).
// It renders every token and primitive in its states, so changes to the design
// system can be checked visually in one place.

const SWATCHES = [
  { name: 'Chassis', token: 'background', role: 'The frame: navigation sits on it' },
  { name: 'Sheet', token: 'sheet', role: 'The working surface' },
  { name: 'Raised', token: 'card', role: 'Cards, inputs, menus, current nav item' },
  { name: 'Well', token: 'muted', role: 'Recessed areas, readouts' },
  { name: 'Rule', token: 'border', role: 'Dividers' },
  { name: 'Rule strong', token: 'input', role: 'Control boundaries' },
  { name: 'Ink', token: 'foreground', role: 'Primary text' },
  { name: 'Graphite', token: 'muted-foreground', role: 'Secondary text' },
  { name: 'Pencil', token: 'subtle-foreground', role: 'Tertiary text, placeholders' },
  { name: 'Action', token: 'action', role: 'The main button' },
  { name: 'Signal', token: 'primary', role: 'Links, selection, keyboard focus' },
  { name: 'Highlighter', token: 'highlight', role: 'Selection and marked passages' },
  { name: 'Paper', token: 'paper', role: 'A PDF page in the Reader (both themes)' },
  { name: 'Success', token: 'success', role: 'Success state' },
  { name: 'Warning', token: 'warning', role: 'Warning state' },
  { name: 'Danger', token: 'destructive', role: 'Danger state' },
]

/** The type roles from index.css §4, in hierarchy order. Written out in full so Tailwind sees them. */
const TYPE_ROLES = [
  { role: 'type-hero', use: 'Public pages, one per page', sample: 'Start from evidence' },
  { role: 'type-display', use: 'Dashboard greeting', sample: 'Good evening' },
  { role: 'type-title', use: 'Page titles (h1)', sample: 'Attention is all you need' },
  { role: 'type-heading', use: 'Section headings (h2)', sample: 'Planned layout' },
  { role: 'type-subheading', use: 'Card and group titles (h3)', sample: 'Run 14: ViT-B/16, cosine schedule' },
  { role: 'type-lead', use: 'Page descriptions', sample: 'Read and understand a paper deeply.' },
  { role: 'type-body', use: 'Interface text', sample: 'Compare runs by learning rate and batch size.' },
  { role: 'type-meta', use: 'Metadata, captions, hints', sample: 'Updated 2 minutes ago, 14 runs' },
]

const PLANES = [
  { name: 'Chassis', className: 'bg-background', note: 'Plane 0. No shadow.' },
  { name: 'Sheet', className: 'bg-sheet shadow-sheet', note: 'Plane 1. shadow-sheet' },
  { name: 'Raised', className: 'bg-card shadow-raised', note: 'Plane 2. shadow-raised' },
  { name: 'Raised, hover', className: 'bg-card-hover shadow-raised-hover', note: 'surface-interactive on hover' },
  { name: 'Overlay', className: 'bg-popover shadow-overlay', note: 'Plane 3. shadow-overlay' },
]

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border py-8 first-of-type:border-t-0 first-of-type:pt-0">
      <h2 className="m-0 mb-5 type-heading">{title}</h2>
      {children}
    </section>
  )
}

export function DesignSystemPage() {
  useDocumentTitle('Design system')

  return (
    <div className="max-w-page px-5 py-8 md:px-10 md:py-12">
      <PageHeader
        title="Design system"
        description="The tokens and components every Axiom module is built from. Visible in development only."
        actions={
          <Button asChild>
            <Link to="/brand">Brand</Link>
          </Button>
        }
      />

      <Section title="Color">
        <ul className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {SWATCHES.map((s) => (
            <li key={s.name} className="flex items-center gap-3">
              <span className="size-10 shrink-0 rounded-sm border border-border" style={{ background: `var(--${s.token})` }} />
              <span className="min-w-0">
                <span className="block text-sm font-medium">
                  {s.name} <code className="font-mono text-xs text-subtle-foreground">{s.token}</code>
                </span>
                <span className="block text-xs text-muted-foreground">{s.role}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Planes">
        <p className="m-0 mb-4 max-w-reading text-sm text-muted-foreground">
          Depth tells you what kind of thing you're looking at. Each plane has one surface color and one shadow.
        </p>
        <div className="grid gap-4 rounded-md bg-background p-5 sm:grid-cols-5">
          {PLANES.map((p) => (
            <div key={p.name} className={`rounded-md p-4 ${p.className}`}>
              <p className="m-0 text-sm font-medium">{p.name}</p>
              <p className="m-0 mt-1 text-xs text-muted-foreground">{p.note}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Stages">
        <p className="m-0 mb-4 max-w-reading text-sm text-muted-foreground">
          Each stage of research has a hue. It colors module icons, the map and stage labels, never decoration.
        </p>
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {STAGES.map((stage) => (
            <li key={stage.id} className="grid gap-2">
              <p className={`m-0 text-sm font-medium ${STAGE_STYLES[stage.id].text}`}>{stage.name}</p>
              <p className="m-0 text-xs text-muted-foreground">{stage.summary}</p>
              <div className="flex gap-2">
                {MODULES.filter((m) => m.stage === stage.id).map((m) => (
                  <ModuleGlyph key={m.id} module={m} size="sm" />
                ))}
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Typography">
        <div className="grid gap-6">
          <dl className="m-0 grid gap-5">
            {TYPE_ROLES.map(({ role, use, sample }) => (
              <div key={role} className="grid gap-1 sm:grid-cols-[11rem_1fr] sm:items-baseline sm:gap-6">
                <dt className="type-meta text-subtle-foreground">
                  <code className="font-mono text-foreground">{role}</code>
                  <span className="block font-normal">{use}</span>
                </dt>
                <dd className={`m-0 text-foreground ${role}`}>{sample}</dd>
              </div>
            ))}
          </dl>
          <div>
            <p className="m-0 mb-1 text-xs text-subtle-foreground">Reading: Atkinson Hyperlegible, 18. Marked passage uses the highlighter</p>
            <p className="m-0 max-w-reading text-lg text-foreground">
              We propose a new network architecture based solely on attention mechanisms, dispensing with
              recurrence and convolutions entirely. <span className="highlighted">Experiments on two machine translation tasks
              show these models to be superior in quality</span> while being more parallelizable.
            </p>
          </div>
          <div>
            <p className="m-0 mb-1 text-xs text-subtle-foreground">Interface, 21 / 16 / 14 / 12</p>
            <p className="m-0 text-xl font-semibold tracking-tight">Experiment runs</p>
            <p className="m-0 text-base">Compare runs by learning rate and batch size.</p>
            <p className="m-0 text-sm text-muted-foreground">14 runs, 3 still training. Last updated a minute ago.</p>
            <p className="m-0 text-xs text-subtle-foreground">Sorted by validation loss</p>
          </div>
          <div>
            <p className="m-0 mb-1 text-xs text-subtle-foreground">Characters that must never be confused</p>
            <p className="m-0 text-2xl tracking-wide">Il1| O0 rn m 5S 8B</p>
            <p className="m-0 font-mono text-sm">doi:10.48550/arXiv.1706.03762 lr=3e-4 batch_size=64 seed=1337</p>
          </div>
        </div>
      </Section>

      <Section title="Buttons">
        <div id="buttons" className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary">
              <Plus /> New experiment
            </Button>
            <Button variant="secondary">Compare runs</Button>
            <Button variant="outline">
              <Download /> Export CSV
            </Button>
            <Button variant="ghost">Cancel</Button>
            <Button variant="destructive">
              <Trash2 /> Delete run
            </Button>
            <Button variant="link">View paper</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" loading>
              <FlaskConical /> Starting run
            </Button>
            <Button variant="primary" disabled>
              Start run
            </Button>
            <Button variant="secondary" disabled>
              Compare runs
            </Button>
            <Button variant="ghost" size="icon" aria-label="Search">
              <Search />
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm">Small</Button>
            <Button size="md">Medium</Button>
            <Button size="lg">Large</Button>
          </div>
        </div>
      </Section>

      <Section title="Inputs">
        <div className="grid max-w-reading gap-5 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="ds-search">Search papers</Label>
            <Input id="ds-search" placeholder="Title, author or DOI" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ds-lr">Learning rate</Label>
            <Input id="ds-lr" defaultValue="3e-4" className="font-mono" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ds-doi">DOI</Label>
            <Input id="ds-doi" defaultValue="10.48550/arXiv" aria-invalid="true" aria-describedby="ds-doi-error" />
            <p id="ds-doi-error" className="m-0 text-xs text-destructive">
              Enter a full DOI, such as 10.48550/arXiv.1706.03762.
            </p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ds-disabled">Dataset</Label>
            <Input id="ds-disabled" defaultValue="ImageNet-1k" disabled />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ds-select">Add to workspace</Label>
            <NativeSelect id="ds-select" defaultValue="">
              <option value="">No workspace</option>
              <option value="a">Transformer survey</option>
            </NativeSelect>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="ds-select-disabled">Venue</Label>
            <NativeSelect id="ds-select-disabled" disabled defaultValue="">
              <option value="">Not available yet</option>
            </NativeSelect>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="ds-notes">Description</Label>
            <Textarea id="ds-notes" placeholder="The question, its scope, or what you hope to find" />
          </div>
        </div>
      </Section>

      <Section title="Confirmation and errors">
        <div className="grid max-w-reading gap-5">
          <div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive">
                  <Trash2 /> Delete run
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <div>
                  <AlertDialogTitle>Delete “Run 14”?</AlertDialogTitle>
                  <AlertDialogDescription>AlertDialog: for irreversible actions only. Focus starts on Cancel; Escape cancels.</AlertDialogDescription>
                </div>
                <AlertDialogFooter>
                  <AlertDialogCancel asChild>
                    <Button variant="ghost">Cancel</Button>
                  </AlertDialogCancel>
                  <AlertDialogCancel asChild>
                    <Button variant="destructive">Delete run</Button>
                  </AlertDialogCancel>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          <ErrorNotice title="Couldn't load your workspaces" error={new ApiError('Could not reach the Axiom API', 0)} onRetry={() => {}} />
        </div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Preprint</Badge>
          <Badge variant="primary">Selected</Badge>
          <Badge variant="success">Completed</Badge>
          <Badge variant="warning">Diverging</Badge>
          <Badge variant="danger">Failed</Badge>
          <span className="ml-4 flex items-center gap-1.5 text-xs text-muted-foreground">
            Shortcut hint <Kbd>Ctrl K</Kbd>
          </span>
        </div>
      </Section>

      <Section title="Card">
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>Run 14: ViT-B/16, cosine schedule</CardTitle>
            <CardDescription>Started 2 hours ago on 1 GPU</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="m-0 grid grid-cols-2 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Validation loss</dt>
              <dd className="m-0 font-mono tabular">0.4127</dd>
              <dt className="text-muted-foreground">Top-1 accuracy</dt>
              <dd className="m-0 font-mono tabular">81.6%</dd>
            </dl>
          </CardContent>
          <CardFooter>
            <Badge variant="success">Completed</Badge>
            <Button size="sm" variant="ghost" className="ml-auto">
              Open run
            </Button>
          </CardFooter>
        </Card>
      </Section>

      <Section title="Data visualization">
        <DataVizSample />
      </Section>

      <Section title="Layout archetypes">
        <p className="m-0 mb-4 max-w-reading text-sm text-muted-foreground">
          Modules don't share one page template. Each uses the archetype that fits its work.
        </p>
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {(['document', 'reader', 'canvas', 'console'] as const).map((layout) => (
            <li key={layout} className="rounded-md border border-border p-3">
              <p className="m-0 text-sm font-medium capitalize">{layout}</p>
              <p className="m-0 mt-1 text-xs text-muted-foreground">
                {MODULES.filter((m) => m.layout === layout)
                  .map((m) => m.name)
                  .join(', ')}
              </p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  )
}

/** The Visual Lab's shared pieces, on a computed function: |1 − ηλ|ᵗ, the distance left
 * after t gradient steps on a one-dimensional quadratic with curvature λ = 1. */
function DataVizSample() {
  const [rate, setRate] = useState(0.3)
  const points = (r: number) => Array.from({ length: 25 }, (_, t) => ({ x: t, y: Math.abs(1 - r) ** t }))
  const ramp = Array.from({ length: 11 }, (_, i) => i / 10)
  return (
    <div id="data-visualization" className="grid scroll-mt-20 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid gap-4">
        <ul className="m-0 flex list-none flex-wrap gap-4 p-0">
          {SERIES.map((color, i) => (
            <li key={color} className="flex items-center gap-2 text-sm">
              <span className="size-6 rounded-xs" style={{ background: color }} />
              <code className="font-mono text-xs text-subtle-foreground">data-{i + 1}</code>
            </li>
          ))}
        </ul>
        <div className="grid gap-1">
          <span className="text-xs text-muted-foreground">Sequential, low to high (seq-lo, seq-hi)</span>
          <div className="flex h-5 gap-0.5">{ramp.map((t) => <span key={t} className="flex-1 first:rounded-l-xs last:rounded-r-xs" style={{ background: sequential(t) }} />)}</div>
          <span className="text-xs text-muted-foreground">Diverging, −1 to 1 (div-neg, div-mid, div-pos)</span>
          <div className="flex h-5 gap-0.5">{ramp.map((t) => <span key={t} className="flex-1 first:rounded-l-xs last:rounded-r-xs" style={{ background: diverging(t * 2 - 1) }} />)}</div>
        </div>
        <LineChart
          title="Distance from the minimum after each step"
          xLabel="step t"
          yLabel="|1 − ηλ|ᵗ"
          yScale="log"
          series={[
            { id: 'rate', label: `η = ${rate.toFixed(2)}`, color: SERIES[0], points: points(rate) },
            { id: 'half', label: 'η = 0.50', color: SERIES[1], points: points(0.5) },
          ]}
        />
      </div>
      <div className="grid content-start gap-5">
        <NumberControl
          label="Learning rate η"
          value={rate}
          display={rate.toFixed(2)}
          hint="A NumberControl: drag the slider or type an exact value."
          slider={{ min: 0.05, max: 1.95, step: 0.05, position: (v) => v, valueAt: (p) => p }}
          field={{ min: 0.05, max: 1.95, step: 'any' }}
          onChange={(v) => setRate(Math.min(1.95, Math.max(0.05, v)))}
        />
        <Readout items={[{ label: 'Factor per step', value: Math.abs(1 - rate).toFixed(2) }, { label: 'After 24 steps', value: (Math.abs(1 - rate) ** 24).toExponential(1) }]} />
        <Equation tex={String.raw`\theta_{t+1} = \theta_t - \eta \nabla L(\theta_t)`} />
      </div>
    </div>
  )
}
