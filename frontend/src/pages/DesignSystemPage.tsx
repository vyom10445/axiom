import { Download, FlaskConical, Plus, Search, Trash2 } from 'lucide-react'
import { MODULES } from '@/app/modules'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'

// Development-only reference page (route registered only when import.meta.env.DEV).
// It renders every token and primitive in its states, so changes to the design
// system can be checked visually in one place.

const SWATCHES = [
  { name: 'Paper', token: 'background', role: 'App canvas' },
  { name: 'Sheet', token: 'card', role: 'Panels, cards, inputs' },
  { name: 'Tray', token: 'accent', role: 'Hover, secondary buttons' },
  { name: 'Rule', token: 'border', role: 'Dividers' },
  { name: 'Rule strong', token: 'input', role: 'Control boundaries' },
  { name: 'Ink', token: 'foreground', role: 'Primary text' },
  { name: 'Graphite', token: 'muted-foreground', role: 'Secondary text' },
  { name: 'Pencil', token: 'subtle-foreground', role: 'Tertiary text, placeholders' },
  { name: 'Ballpoint', token: 'primary', role: 'Actions, links, keyboard focus' },
  { name: 'Highlighter', token: 'highlight', role: 'Current location, selection, marked text' },
  { name: 'Moss', token: 'success', role: 'Success state' },
  { name: 'Ochre', token: 'warning', role: 'Warning state' },
  { name: 'Red pen', token: 'destructive', role: 'Danger state' },
]

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border py-8 first-of-type:border-t-0 first-of-type:pt-0">
      <h2 className="m-0 mb-5 text-base font-semibold">{title}</h2>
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

      <Section title="Typography">
        <div className="grid gap-6">
          <div>
            <p className="m-0 mb-1 text-xs text-subtle-foreground">Page titles, 48 and 36, with the highlighter stroke</p>
            <p className="m-0 text-4xl tracking-tight">
              <span className="highlighted">Attention is all you need</span>
            </p>
            <p className="m-0 text-3xl tracking-tight">Scaling laws for neural language models</p>
          </div>
          <div>
            <p className="m-0 mb-1 text-xs text-subtle-foreground">Reading, 18</p>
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
        </div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Preprint</Badge>
          <Badge variant="primary">Selected</Badge>
          <Badge variant="success">Completed</Badge>
          <Badge variant="warning">Diverging</Badge>
          <Badge variant="danger">Failed</Badge>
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
