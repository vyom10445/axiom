// cn(): join class names and resolve Tailwind conflicts, so a later class wins:
//   cn('px-3 text-sm', isDense && 'px-2')  →  'text-sm px-2'
// Comes from shadcn's `cn` package (a drop-in for clsx + tailwind-merge).
export { cn } from 'cn'
