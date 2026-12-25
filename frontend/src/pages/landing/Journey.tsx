import { Link } from 'react-router'
import { MODULES, STAGE_STYLES, STAGES } from '@/app/modules'
import { cn } from '@/lib/utils'

/**
 * The ten modules as one line of work. The line draws itself with the scroll (index.css,
 * draw-with-scroll) and passes through the four stages in order.
 */
export function Journey() {
  return (
    <ol role="list" className="relative m-0 grid list-none gap-14 p-0 pl-8 md:gap-20 md:pl-14">
      <span aria-hidden="true" className="draw-with-scroll absolute top-3 bottom-10 left-[3px] w-[1.5px] origin-top bg-input md:left-[5px]" />
      {STAGES.map((stage) => (
        <li key={stage.id} className="relative grid gap-x-10 gap-y-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <span aria-hidden="true" className={cn('absolute top-2.5 -left-8 size-2 rounded-full ring-4 ring-background md:top-4 md:-left-14 md:size-3', STAGE_STYLES[stage.id].bg)} />
          <div>
            <h3 className="m-0 type-title text-foreground">{stage.name}</h3>
            <p className="m-0 mt-2 max-w-[22rem] type-lead text-muted-foreground">{stage.summary}</p>
          </div>
          <ul role="list" className="m-0 grid list-none content-start p-0">
            {MODULES.filter((m) => m.stage === stage.id).map((module) => {
              const Icon = module.icon
              return (
                <li key={module.id}>
                  <Link to={module.path} className="group -mx-3 grid grid-cols-[1.25rem_1fr] items-baseline gap-x-3 rounded-sm px-3 py-2.5 no-underline transition-colors hover:bg-accent sm:grid-cols-[1.25rem_13.5rem_1fr]">
                    <Icon aria-hidden="true" className={cn('mt-1 size-4.5 self-start', STAGE_STYLES[stage.id].text)} />
                    <span className="type-lead font-semibold text-foreground">{module.name}</span>
                    <span className="col-start-2 type-body text-muted-foreground sm:col-start-3">{module.summary}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </li>
      ))}
    </ol>
  )
}
