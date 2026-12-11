import * as React from "react";

/**
 * Test double for @/components/ui/select (Radix). Renders one native select
 * combining the trigger attributes and content items, so component tests can
 * drive selects with userEvent in happy-dom without Radix pointer emulation.
 * Only for tests: never alias this in application code.
 */

type ItemDef = { value: string; label: React.ReactNode };

function collectItems(node: React.ReactNode, out: ItemDef[]): void {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as { value?: unknown; children?: React.ReactNode };
    if (child.type === SelectItem && typeof props.value === "string") {
      out.push({ value: props.value, label: props.children });
      return;
    }
    if (props.children) collectItems(props.children, out);
  });
}

function findTriggerProps(node: React.ReactNode): Record<string, unknown> {
  let found: Record<string, unknown> = {};
  const walk = (n: React.ReactNode): void => {
    React.Children.forEach(n, (child) => {
      if (!React.isValidElement(child)) return;
      if (child.type === SelectTrigger) {
        found = child.props as Record<string, unknown>;
        return;
      }
      const props = child.props as { children?: React.ReactNode };
      if (props.children) walk(props.children);
    });
  };
  walk(node);
  return found;
}

export function Select({
  value,
  onValueChange,
  disabled,
  children,
}: {
  value?: string;
  onValueChange?: (v: string) => void;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  const items: ItemDef[] = [];
  collectItems(children, items);
  const trigger = findTriggerProps(children);
  return (
    <select
      aria-label={(trigger["aria-label"] as string | undefined) ?? undefined}
      aria-invalid={(trigger["aria-invalid"] as boolean | undefined) ?? undefined}
      aria-describedby={(trigger["aria-describedby"] as string | undefined) ?? undefined}
      id={trigger.id as string | undefined}
      value={value ?? ""}
      disabled={disabled}
      onChange={(e) => onValueChange?.(e.target.value)}
    >
      {items.map((item) => (
        <option key={item.value} value={item.value}>
          {item.label}
        </option>
      ))}
    </select>
  );
}

export function SelectTrigger({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

export function SelectValue() {
  return null;
}

export function SelectContent({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

export function SelectItem({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

export function SelectGroup({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

export function SelectLabel({ children }: { children?: React.ReactNode }) {
  return <>{children}</>;
}

export function SelectSeparator() {
  return null;
}

export function SelectScrollUpButton() {
  return null;
}

export function SelectScrollDownButton() {
  return null;
}
