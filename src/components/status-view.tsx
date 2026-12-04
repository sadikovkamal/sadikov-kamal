import { cn } from "@/lib/utils";

/**
 * Centered status screen (404, errors, empty pages): a big serif glyph,
 * a title, a line of help and actions. Works in server and client trees.
 */
export function StatusView({
  glyph,
  title,
  text,
  reference,
  children,
  className,
}: {
  /** Large mathematical glyph, e.g. "∄" for not found, "÷0" for errors. */
  glyph: string;
  title: string;
  text?: string;
  reference?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("animate-rise mx-auto flex max-w-md flex-col items-center gap-4 px-6 py-20 text-center", className)}>
      <p aria-hidden className="font-display text-8xl leading-none text-accent-brand">
        {glyph}
      </p>
      <h1 className="font-display text-4xl leading-tight">{title}</h1>
      {text && <p className="text-muted-foreground">{text}</p>}
      {reference && <p className="font-mono text-xs text-muted-foreground">ref: {reference}</p>}
      {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}
