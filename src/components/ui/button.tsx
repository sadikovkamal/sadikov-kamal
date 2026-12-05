import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-line2 bg-s2 font-sans text-[13px] leading-none font-medium whitespace-nowrap text-ink transition-[background,border-color,color,transform,box-shadow] duration-[120ms] outline-none select-none hover:bg-s3 hover:border-ink3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc-ink active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-err [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-acc text-white shadow-[inset_0_1px_0_rgba(255,255,255,.2),0_1px_2px_rgba(0,0,0,.3)] hover:border-transparent hover:bg-acc-h",
        outline: "aria-expanded:bg-s3",
        secondary: "aria-expanded:bg-s3",
        ghost:
          "border-transparent bg-transparent text-ink2 hover:border-transparent hover:bg-s2 hover:text-ink aria-expanded:bg-s2 aria-expanded:text-ink",
        destructive:
          "border-transparent bg-err-soft text-err hover:border-err hover:bg-err-soft",
        link: "h-auto! border-transparent bg-transparent px-0! text-acc-ink underline-offset-4 hover:border-transparent hover:bg-transparent hover:underline",
      },
      size: {
        default: "h-9 gap-2 px-3.5",
        xs: "h-6 gap-1 rounded-md px-2 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-[30px] gap-1.5 rounded-[7px] px-2.5 text-[12.5px] [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 gap-2 rounded-[10px] px-[18px] text-sm",
        icon: "size-9",
        "icon-xs": "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-[30px] rounded-[7px] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-lg": "size-11 rounded-[10px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
