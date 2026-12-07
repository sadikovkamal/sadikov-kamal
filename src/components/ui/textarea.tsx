import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full min-w-0 rounded-lg border border-line2 bg-bg px-3 py-2.5 text-base leading-normal text-ink transition-[border-color,box-shadow] duration-[120ms] outline-none [overflow-wrap:anywhere] placeholder:text-ink3 focus-visible:border-acc focus-visible:shadow-[0_0_0_3px_var(--g-acc-soft)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-err aria-invalid:shadow-[0_0_0_3px_var(--g-err-soft)] md:text-sm",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
