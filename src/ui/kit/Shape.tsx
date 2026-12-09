import type { HTMLAttributes, ReactNode } from "react";
import type { CssVars } from "./cssVars";

export type ShapeKind = "cut" | "cut4" | "tab" | "mix";
export type ShapeTag = "div" | "section" | "article" | "li" | "label";

export function shapeClass(kind: ShapeKind, interactive = false, extra?: string): string {
  return ["shape", `s-${kind}`, interactive ? "focusable" : "", extra ?? ""].filter(Boolean).join(" ");
}

export type ShapeProps = Omit<HTMLAttributes<HTMLElement>, "style"> & {
  kind: ShapeKind;
  as?: ShapeTag;
  interactive?: boolean;
  tabWidth?: number;
  style?: CssVars;
  children?: ReactNode;
};

export function Shape({ kind, as: Tag = "div", interactive = false, tabWidth, className, style, children, ...rest }: ShapeProps) {
  const vars: CssVars = { ...(tabWidth === undefined ? {} : { "--tw": `${tabWidth}px` }), ...style };
  return (
    <Tag className={shapeClass(kind, interactive, className)} style={vars} {...rest}>
      {children}
    </Tag>
  );
}
