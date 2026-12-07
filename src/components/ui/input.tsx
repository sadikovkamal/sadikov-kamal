import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-lg border border-line2 bg-bg px-3 py-1 text-base text-ink transition-[border-color,box-shadow] duration-[120ms] outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-ink placeholder:text-ink3 focus-visible:border-acc focus-visible:shadow-[0_0_0_3px_var(--g-acc-soft)] focus-visible:outline-none disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-err aria-invalid:shadow-[0_0_0_3px_var(--g-err-soft)] md:text-sm",
        className
      )}
      {...props}
    />
  )
}

export { Input }
