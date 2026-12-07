import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "group/badge inline-flex h-[22px] w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden rounded-md border border-transparent px-2 text-xs leading-none font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-acc-ink [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-acc-soft text-acc-ink",
        secondary: "bg-s3 text-ink2 [a]:hover:text-ink",
        destructive: "bg-err-soft text-err",
        success: "bg-ok-soft text-ok",
        warning: "bg-warn-soft text-warn",
        info: "bg-info-soft text-info",
        outline: "border-line2 bg-transparent text-ink2 [a]:hover:bg-s2",
        ghost: "text-ink2 hover:bg-s2",
        link: "text-acc-ink underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant }), className),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
