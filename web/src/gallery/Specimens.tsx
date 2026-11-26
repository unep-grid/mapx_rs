// SPDX-License-Identifier: GPL-3.0-or-later
// Every component in every state, for one theme (rendered once per theme by
// Gallery.tsx). Developer page: labels are plain English, not translated.
import { Bell, Check, Info, Layers, Plus, Settings, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type * as React from 'react';

import { IconButton } from '@/components/icon-button';
import { Panel } from '@/components/panel';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button, type ButtonProps, buttonVariants } from '@/components/ui/button';
import { Checkbox, checkboxClass } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  DialogContent,
  dialogContentClass,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  menuContentClass,
  DropdownMenuItem,
  menuItemClass,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input, inputClass } from '@/components/ui/input';
import { Popover, PopoverContent, popoverContentClass, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  selectContentClass,
  SelectGroup,
  SelectItem,
  selectItemClass,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Switch, switchClass } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger, tabsTriggerClass } from '@/components/ui/tabs';
import { toastVariants } from '@/components/ui/toast';
import { Tooltip, TooltipContent, tooltipContentClass, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

import { forceState } from './force-state';
import type { SectionName } from './sections';

function Section({ name, children }: { name: SectionName; children: React.ReactNode }) {
  return (
    <section data-gallery-section={name} className="flex flex-col gap-3 border-t pt-4">
      <h3 className="text-body font-semibold">{name}</h3>
      {children}
    </section>
  );
}

/** A labelled row of samples. */
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-meta text-muted-foreground">{label}</p>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

/**
 * Static picture of an open floating surface, built from the component's own
 * classes. Hidden from assistive technology and inert: the live control next
 * to it is the accessible one.
 */
function Specimen({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div aria-hidden="true" inert className={cn('flex flex-wrap items-start gap-3', className)}>
      {children}
    </div>
  );
}

const buttonStates = ['rest', 'hover', 'active', 'focus-visible', 'disabled'] as const;
const buttonVariantNames = ['default', 'secondary', 'destructive', 'outline', 'ghost', 'link'] as const;

function stateClass(classes: string, state: (typeof buttonStates)[number]): string | undefined {
  return state === 'rest' || state === 'disabled' ? undefined : forceState(classes, state);
}

function ButtonSection() {
  return (
    <Section name="Button">
      {buttonVariantNames.map((variant) => (
        <Row key={variant} label={`${variant}: rest, hover, active, focus, disabled`}>
          {buttonStates.map((state) => (
            <Button
              key={state}
              type="button"
              variant={variant}
              disabled={state === 'disabled'}
              className={stateClass(buttonVariants({ variant }), state)}
            >
              {state === 'rest' ? 'Button' : state === 'focus-visible' ? 'focus' : state}
            </Button>
          ))}
        </Row>
      ))}
      <Row label="Sizes, with icon">
        {(['sm', 'default', 'lg'] as const).map((size) => (
          <Button key={size} type="button" size={size}>
            <Plus aria-hidden="true" />
            {size}
          </Button>
        ))}
      </Row>
    </Section>
  );
}

function IconButtonSection() {
  const variants: NonNullable<ButtonProps['variant']>[] = ['ghost', 'outline', 'default', 'secondary', 'destructive'];
  return (
    <Section name="Icon button">
      {variants.map((variant) => (
        <Row key={variant} label={`${variant}: rest, hover, active, focus, disabled`}>
          {buttonStates.map((state) => (
            <IconButton
              key={state}
              aria-label={`Settings (${variant}, ${state})`}
              variant={variant}
              disabled={state === 'disabled'}
              className={stateClass(buttonVariants({ variant }), state)}
            >
              <Settings />
            </IconButton>
          ))}
        </Row>
      ))}
      <Row label="Sizes: sm, default, lg">
        {(['sm', 'default', 'lg'] as const).map((size) => (
          <IconButton key={size} aria-label={`Layers (${size})`} size={size} variant="outline">
            <Layers />
          </IconButton>
        ))}
      </Row>
    </Section>
  );
}

interface FieldProps {
  label: string;
  hint?: string;
  children: (ids: { id: string; hintId: string }) => React.ReactNode;
}

function Field({ label, children, hint }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="flex w-56 flex-col gap-1">
      <label htmlFor={id} className="text-small font-medium">
        {label}
      </label>
      {children({ id, hintId })}
      {hint && (
        <p id={hintId} className="text-meta text-destructive">
          {hint}
        </p>
      )}
    </div>
  );
}

function InputSection() {
  return (
    <Section name="Input">
      <Row label="Placeholder, filled, focus, disabled, invalid">
        <Field label="Empty">{({ id }) => <Input id={id} placeholder="Search layers" />}</Field>
        <Field label="Filled">{({ id }) => <Input id={id} defaultValue="Forest cover" />}</Field>
        <Field label="Focus">
          {({ id }) => <Input id={id} defaultValue="Focused" className={forceState(inputClass, 'focus-visible')} />}
        </Field>
        <Field label="Disabled">{({ id }) => <Input id={id} disabled defaultValue="Read only" />}</Field>
        <Field label="Invalid" hint="Enter a number">
          {({ id, hintId }) => <Input id={id} aria-invalid aria-describedby={hintId} defaultValue="abc" />}
        </Field>
      </Row>
    </Section>
  );
}

function BasemapItems() {
  return (
    <SelectGroup>
      <SelectLabel>Basemaps</SelectLabel>
      <SelectItem value="streets">Streets</SelectItem>
      <SelectItem value="satellite">Satellite</SelectItem>
      <SelectSeparator />
      <SelectItem value="none" disabled>
        None
      </SelectItem>
    </SelectGroup>
  );
}

function SelectSection() {
  return (
    <Section name="Select">
      <Row label="Placeholder, value, small, disabled, invalid (open any of them)">
        <Field label="Basemap">
          {({ id }) => (
            <Select>
              <SelectTrigger id={id}>
                <SelectValue placeholder="Choose" />
              </SelectTrigger>
              <SelectContent>
                <BasemapItems />
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="With value">
          {({ id }) => (
            <Select defaultValue="satellite">
              <SelectTrigger id={id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <BasemapItems />
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Small">
          {({ id }) => (
            <Select defaultValue="streets">
              <SelectTrigger id={id} size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <BasemapItems />
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Disabled">
          {({ id }) => (
            <Select disabled defaultValue="streets">
              <SelectTrigger id={id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <BasemapItems />
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Invalid" hint="Required">
          {({ id, hintId }) => (
            <Select>
              <SelectTrigger id={id} aria-invalid aria-describedby={hintId}>
                <SelectValue placeholder="Choose" />
              </SelectTrigger>
              <SelectContent>
                <BasemapItems />
              </SelectContent>
            </Select>
          )}
        </Field>
      </Row>
      <Row label="Open (static preview): selected item, highlighted item, disabled item">
        <Specimen>
          <div className={cn(selectContentClass, 'relative w-48 p-1')}>
            <div className="px-2 py-1.5 text-meta text-muted-foreground">Basemaps</div>
            <div className={selectItemClass}>
              Streets
              <Check className="absolute end-2 size-4" />
            </div>
            <div className={selectItemClass} data-highlighted="">
              Satellite
            </div>
            <div className={selectItemClass} data-disabled="">
              None
            </div>
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

function CheckboxSection() {
  const samples: { label: string; props: React.ComponentProps<typeof Checkbox> }[] = [
    { label: 'Unchecked', props: {} },
    { label: 'Checked', props: { defaultChecked: true } },
    { label: 'Mixed', props: { checked: 'indeterminate' } },
    { label: 'Focus', props: { className: forceState(checkboxClass, 'focus-visible') } },
    { label: 'Disabled', props: { disabled: true } },
    { label: 'Disabled checked', props: { disabled: true, defaultChecked: true } },
    { label: 'Invalid', props: { 'aria-invalid': true } },
  ];
  return (
    <Section name="Checkbox">
      <Row label="States">
        {samples.map(({ label, props }) => (
          <LabelledControl key={label} label={label}>
            {(id) => <Checkbox id={id} {...props} />}
          </LabelledControl>
        ))}
      </Row>
    </Section>
  );
}

function LabelledControl({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      {children(id)}
      <label htmlFor={id} className="text-small">
        {label}
      </label>
    </div>
  );
}

function SwitchSection() {
  const samples: { label: string; props: React.ComponentProps<typeof Switch> }[] = [
    { label: 'Off', props: {} },
    { label: 'On', props: { defaultChecked: true } },
    { label: 'Focus', props: { className: forceState(switchClass, 'focus-visible') } },
    { label: 'Disabled off', props: { disabled: true } },
    { label: 'Disabled on', props: { disabled: true, defaultChecked: true } },
  ];
  return (
    <Section name="Switch">
      <Row label="States">
        {samples.map(({ label, props }) => (
          <LabelledControl key={label} label={label}>
            {(id) => <Switch id={id} {...props} />}
          </LabelledControl>
        ))}
      </Row>
    </Section>
  );
}

function SliderSection() {
  const [value, setValue] = useState([40]);
  return (
    <Section name="Slider">
      <div className="flex max-w-sm flex-col gap-4">
        <Row label={`Single value: ${value[0]}`}>
          <Slider value={value} onValueChange={setValue} thumbLabels={['Opacity']} />
        </Row>
        <Row label="Range">
          <Slider defaultValue={[20, 70]} thumbLabels={['Minimum year', 'Maximum year']} />
        </Row>
        <Row label="Disabled">
          <Slider defaultValue={[60]} disabled thumbLabels={['Disabled']} />
        </Row>
      </div>
    </Section>
  );
}

function TabsSection() {
  return (
    <Section name="Tabs">
      <Row label="Selected, rest, disabled (arrow keys move)">
        <Tabs defaultValue="layers" className="w-full max-w-sm">
          <TabsList aria-label="Panels">
            <TabsTrigger value="layers">Layers</TabsTrigger>
            <TabsTrigger value="tools">Tools</TabsTrigger>
            <TabsTrigger value="off" disabled>
              Off
            </TabsTrigger>
          </TabsList>
          <TabsContent value="layers" className="text-small">
            Layer list
          </TabsContent>
          <TabsContent value="tools" className="text-small">
            Tool list
          </TabsContent>
        </Tabs>
      </Row>
      <Row label="Hover, focus (static)">
        <Specimen>
          <div className="inline-flex h-9 items-center rounded-lg bg-muted p-0.75 text-muted-foreground">
            <span className={cn(tabsTriggerClass, forceState(tabsTriggerClass, 'hover'))}>Hover</span>
            <span className={cn(tabsTriggerClass, forceState(tabsTriggerClass, 'focus-visible'))}>Focus</span>
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

function BadgeSection() {
  const variants: NonNullable<BadgeProps['variant']>[] = ['default', 'secondary', 'destructive', 'outline'];
  return (
    <Section name="Badge">
      <Row label="Variants, with icon, as a link">
        {variants.map((variant) => (
          <Badge key={variant} variant={variant}>
            {variant}
          </Badge>
        ))}
        <Badge variant="secondary">
          <Check aria-hidden="true" />
          Verified
        </Badge>
        <Badge asChild variant="outline">
          <a href="#gallery-top">Link badge</a>
        </Badge>
      </Row>
    </Section>
  );
}

/** Takes the dialog out of fixed centring for an in-flow preview. */
const staticDialog = 'relative top-auto left-auto z-0 translate-x-0 translate-y-0 sm:max-w-md';

function DialogSection() {
  return (
    <Section name="Dialog">
      <Row label="Open on demand">
        <Dialog>
          <DialogTrigger asChild>
            <Button type="button" variant="outline">
              Open dialog
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Share view</DialogTitle>
              <DialogDescription>Anyone with the link can open this view.</DialogDescription>
            </DialogHeader>
            <Input aria-label="Link" readOnly defaultValue="https://app.mapx.org/view/abc" />
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </DialogClose>
              <DialogClose asChild>
                <Button type="button">Copy link</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Row>
      <Row label="Open (static preview, without scrim)">
        <Specimen>
          <div className={cn(dialogContentClass, staticDialog)}>
            <div className="flex flex-col gap-2">
              <p className="text-title leading-none font-semibold">Share view</p>
              <p className="text-small text-muted-foreground">Anyone with the link can open this view.</p>
            </div>
            <div className="flex justify-end gap-2">
              <span className={buttonVariants({ variant: 'outline' })}>Cancel</span>
              <span className={buttonVariants()}>Copy link</span>
            </div>
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

function PopoverSection() {
  return (
    <Section name="Popover">
      <Row label="Open on demand">
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline">
              <Info aria-hidden="true" />
              Open popover
            </Button>
          </PopoverTrigger>
          <PopoverContent aria-label="Layer details" className="flex flex-col gap-2">
            <p className="text-small font-semibold">Forest cover</p>
            <p className="text-small text-muted-foreground">Tree canopy above 30 %, 2020.</p>
            <Button type="button" size="sm" variant="secondary" className="self-start">
              Zoom to layer
            </Button>
          </PopoverContent>
        </Popover>
      </Row>
      <Row label="Open (static preview)">
        <Specimen>
          <div className={cn(popoverContentClass, 'flex flex-col gap-2')}>
            <p className="text-small font-semibold">Forest cover</p>
            <p className="text-small text-muted-foreground">Tree canopy above 30 %, 2020.</p>
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

function TooltipSection() {
  return (
    <Section name="Tooltip">
      <Row label="Shown on hover or keyboard focus">
        <Tooltip>
          <TooltipTrigger asChild>
            <IconButton aria-label="Notifications" variant="outline">
              <Bell />
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>Notifications (N)</TooltipContent>
        </Tooltip>
      </Row>
      <Row label="Shown (static preview)">
        <Specimen>
          <div className={tooltipContentClass}>Notifications (N)</div>
        </Specimen>
      </Row>
    </Section>
  );
}

function MenuSection() {
  const [legend, setLegend] = useState(true);
  const [unit, setUnit] = useState('km');
  return (
    <Section name="Menu">
      <Row label="Open on demand (items, checkbox, radio, submenu, disabled, destructive)">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline">
              Open menu
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-56">
            <DropdownMenuLabel>View</DropdownMenuLabel>
            <DropdownMenuItem>
              Zoom to layer
              <DropdownMenuShortcut>Z</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled>Export</DropdownMenuItem>
            <DropdownMenuCheckboxItem checked={legend} onCheckedChange={setLegend}>
              Legend
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={unit} onValueChange={setUnit}>
              <DropdownMenuRadioItem value="km">Kilometres</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="mi">Miles</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuItem>Duplicate</DropdownMenuItem>
                <DropdownMenuItem>Rename</DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem variant="destructive">
              <Trash2 aria-hidden="true" />
              Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Row>
      <Row label="Open (static preview): rest, highlighted, disabled, destructive">
        <Specimen>
          <div className={cn(menuContentClass, 'w-56')}>
            <div className="px-2 py-1.5 text-small font-medium">View</div>
            <div className={menuItemClass}>Zoom to layer</div>
            <div className={menuItemClass} data-highlighted="">
              Legend
            </div>
            <div className={menuItemClass} data-disabled="">
              Export
            </div>
            <div className="-mx-1 my-1 h-px bg-border" />
            <div className={menuItemClass} data-variant="destructive">
              <Trash2 />
              Remove
            </div>
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

function ToastSection() {
  return (
    <Section name="Toast">
      <Row label="Show on demand (bottom corner)">
        <Button
          type="button"
          variant="outline"
          onClick={() => toast({ title: 'View saved', description: 'Forest cover, 2020' })}
        >
          Show toast
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            toast({
              title: 'Layer removed',
              action: {
                label: 'Undo',
                altText: 'Undo removing the layer',
                onClick: () => toast({ title: 'Layer restored' }),
              },
            })
          }
        >
          Toast with action
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            toast({ title: 'Upload failed', description: 'The file is too large.', variant: 'destructive' })
          }
        >
          Destructive toast
        </Button>
      </Row>
      <Row label="Shown (static preview): default, destructive">
        <Specimen className="flex-col">
          <div data-variant="default" className={cn(toastVariants(), 'w-80')}>
            <div className="grid gap-1">
              <p className="text-small font-semibold">View saved</p>
              <p className="text-small">Forest cover, 2020</p>
            </div>
          </div>
          <div data-variant="destructive" className={cn(toastVariants({ variant: 'destructive' }), 'w-80')}>
            <div className="grid gap-1">
              <p className="text-small font-semibold">Upload failed</p>
              <p className="text-small">The file is too large.</p>
            </div>
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

function PanelSection() {
  return (
    <Section name="Panel">
      <div className="grid gap-3 sm:grid-cols-2">
        <Panel
          title="Layers"
          headingLevel={4}
          actions={
            <IconButton aria-label="Add layer" size="sm">
              <Plus />
            </IconButton>
          }
        >
          <p className="text-small text-muted-foreground">Static panel with an action.</p>
        </Panel>
        <Panel title="Legend" headingLevel={4} collapsible>
          <p className="text-small text-muted-foreground">Collapsible, open.</p>
        </Panel>
        <Panel title="Filters" headingLevel={4} collapsible defaultOpen={false}>
          <p className="text-small text-muted-foreground">Collapsible, closed.</p>
        </Panel>
      </div>
    </Section>
  );
}

/** All component sections for the current theme scope. */
export function Specimens() {
  return (
    <div className="flex flex-col gap-6">
      <ButtonSection />
      <IconButtonSection />
      <InputSection />
      <SelectSection />
      <CheckboxSection />
      <SwitchSection />
      <SliderSection />
      <TabsSection />
      <BadgeSection />
      <DialogSection />
      <PopoverSection />
      <TooltipSection />
      <MenuSection />
      <ToastSection />
      <PanelSection />
    </div>
  );
}
