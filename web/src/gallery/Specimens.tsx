// SPDX-License-Identifier: GPL-3.0-or-later
// Every component in every state, for one theme (rendered once per theme by
// Gallery.tsx). Developer page: labels are plain English, not translated.
// Each sample carries a `data-state-id` from the inventory in sections.ts.
import {
  Bell,
  Check,
  ChevronRight,
  Circle,
  Info,
  Layers,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useId, useState } from 'react';
import type * as React from 'react';

import { IconButton } from '@/components/icon-button';
import { Panel } from '@/components/panel';
import { Splitter, SplitterButtons } from '@/components/splitter';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogClose,
  dialogCloseClass,
  DialogBody,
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
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  menuContentClass,
  menuItemClass,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  popoverContentClass,
  PopoverTrigger,
} from '@/components/ui/popover';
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
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger, tabsTriggerClass } from '@/components/ui/tabs';
import { toastActionClass, toastCloseClass, toastVariants } from '@/components/ui/toast';
import {
  Tooltip,
  TooltipContent,
  tooltipContentClass,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

import { forced, type ForcedState, type ForcedStateProps } from './force-state';
import { GrammarSections } from './Grammar';
import { Row, Section, Specimen } from './parts';
import { sid } from './sid';
import { BUTTON_VARIANTS, INTERACTION_STATES, SIZES } from './sections';

type Interaction = (typeof INTERACTION_STATES)[number];

/** The state to force for a sample; rest and disabled are real states. */
function forcedState(state: Interaction): ForcedState | undefined {
  return state === 'rest' || state === 'disabled'
    ? undefined
    : state === 'focus'
      ? 'focus-visible'
      : state;
}

function ButtonSection() {
  return (
    <Section name="Button">
      {BUTTON_VARIANTS.map((variant) => (
        <Row key={variant} label={`${variant}: rest, hover, active, focus, disabled`}>
          {INTERACTION_STATES.map((state) => (
            <Button
              key={state}
              type="button"
              variant={variant}
              disabled={state === 'disabled'}
              {...forced(forcedState(state))}
              {...sid(`button/${variant}/${state}`)}>
              {state === 'rest' ? 'Button' : state}
            </Button>
          ))}
        </Row>
      ))}
      <Row label="Sizes, with icon">
        {SIZES.map((size) => (
          <Button key={size} type="button" size={size} {...sid(`button/size/${size}`)}>
            <Plus aria-hidden="true" />
            {size}
          </Button>
        ))}
      </Row>
    </Section>
  );
}

function IconButtonSection() {
  return (
    <Section name="Icon button">
      {BUTTON_VARIANTS.map((variant) => (
        <Row key={variant} label={`${variant}: rest, hover, active, focus, disabled`}>
          {INTERACTION_STATES.map((state) => (
            <IconButton
              key={state}
              aria-label={`Settings (${variant}, ${state})`}
              variant={variant}
              disabled={state === 'disabled'}
              {...forced(forcedState(state))}
              {...sid(`icon-button/${variant}/${state}`)}>
              <Settings />
            </IconButton>
          ))}
        </Row>
      ))}
      <Row label="Sizes: sm, default, lg">
        {SIZES.map((size) => (
          <IconButton
            key={size}
            aria-label={`Layers (${size})`}
            size={size}
            variant="outline"
            {...sid(`icon-button/size/${size}`)}>
            <Layers />
          </IconButton>
        ))}
      </Row>
    </Section>
  );
}

interface FieldProps {
  label: string;
  state: string;
  hint?: string;
  children: (ids: { id: string; hintId: string }) => React.ReactNode;
}

function Field({ label, state, children, hint }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="flex w-56 flex-col gap-1" {...sid(state)}>
      <label htmlFor={id} className="text-small">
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
      <Row label="Placeholder, filled, focus, disabled, invalid, invalid with focus, file">
        <Field label="Empty" state="input/empty">
          {({ id }) => <Input id={id} placeholder="Search layers" />}
        </Field>
        <Field label="Filled" state="input/filled">
          {({ id }) => <Input id={id} defaultValue="Forest cover" />}
        </Field>
        <Field label="Focus" state="input/focus">
          {({ id }) => <Input id={id} defaultValue="Focused" {...forced('focus-visible')} />}
        </Field>
        <Field label="Disabled" state="input/disabled">
          {({ id }) => <Input id={id} disabled defaultValue="Read only" />}
        </Field>
        <Field label="Invalid" state="input/invalid" hint="Enter a number">
          {({ id, hintId }) => (
            <Input id={id} aria-invalid aria-describedby={hintId} defaultValue="abc" />
          )}
        </Field>
        <Field label="Invalid, focus" state="input/invalid-focus" hint="Enter a number">
          {({ id, hintId }) => (
            <Input
              id={id}
              aria-invalid
              aria-describedby={hintId}
              defaultValue="abc"
              {...forced('focus-visible')}
            />
          )}
        </Field>
        <Field label="File" state="input/file">
          {({ id }) => <Input id={id} type="file" />}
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

function BasemapSelect({
  label,
  state,
  hint,
  size,
  ...props
}: React.ComponentProps<typeof Select> & {
  label: string;
  state: string;
  hint?: string;
  size?: 'sm' | 'default';
  invalid?: boolean;
  force?: ForcedState;
}) {
  const { invalid, force, ...rootProps } = props;
  return (
    <Field label={label} state={state} hint={hint}>
      {({ id, hintId }) => (
        <Select {...rootProps}>
          <SelectTrigger
            id={id}
            size={size}
            aria-invalid={invalid || undefined}
            aria-describedby={hint ? hintId : undefined}
            {...forced(force)}>
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            <BasemapItems />
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

function SelectSection() {
  return (
    <Section name="Select">
      <Row label="Placeholder, value, small, focus, disabled, invalid (open any live one)">
        <BasemapSelect label="Basemap" state="select/placeholder" />
        <BasemapSelect label="With value" state="select/value" defaultValue="satellite" />
        <BasemapSelect label="Small" state="select/small" size="sm" defaultValue="streets" />
        <BasemapSelect
          label="Focus"
          state="select/focus"
          defaultValue="streets"
          force="focus-visible"
        />
        <BasemapSelect label="Disabled" state="select/disabled" disabled defaultValue="streets" />
        <BasemapSelect label="Invalid" state="select/invalid" hint="Required" invalid />
      </Row>
      <Row label="Open (static preview): label, selected, highlighted, separator, disabled">
        <Specimen>
          <div className={cn(selectContentClass, 'relative w-48 p-1')}>
            <div
              className="px-2 py-1.5 text-meta text-muted-foreground"
              {...sid('select/open/label')}>
              Basemaps
            </div>
            <div className={selectItemClass} {...sid('select/open/selected')}>
              Streets
              <Check className="absolute end-2 size-4" />
            </div>
            <div
              className={selectItemClass}
              data-highlighted=""
              {...sid('select/open/highlighted')}>
              Satellite
            </div>
            <div className="-mx-1 my-1 h-px bg-border" {...sid('select/open/separator')} />
            <div className={selectItemClass} data-disabled="" {...sid('select/open/disabled')}>
              None
            </div>
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

function LabelledControl({
  label,
  state,
  children,
}: {
  label: string;
  state: string;
  children: (id: string) => React.ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2" {...sid(state)}>
      {children(id)}
      <label htmlFor={id} className="text-small">
        {label}
      </label>
    </div>
  );
}

function CheckboxSection() {
  const samples: {
    label: string;
    state: string;
    props: React.ComponentProps<typeof Checkbox> & ForcedStateProps;
  }[] = [
    { label: 'Unchecked', state: 'unchecked', props: {} },
    { label: 'Checked', state: 'checked', props: { defaultChecked: true } },
    { label: 'Mixed', state: 'mixed', props: { checked: 'indeterminate' } },
    { label: 'Focus', state: 'focus', props: forced('focus-visible') },
    { label: 'Disabled', state: 'disabled', props: { disabled: true } },
    {
      label: 'Disabled checked',
      state: 'disabled-checked',
      props: { disabled: true, defaultChecked: true },
    },
    {
      label: 'Disabled mixed',
      state: 'disabled-mixed',
      props: { disabled: true, checked: 'indeterminate' },
    },
    { label: 'Invalid', state: 'invalid', props: { 'aria-invalid': true } },
    {
      label: 'Invalid checked',
      state: 'invalid-checked',
      props: { 'aria-invalid': true, defaultChecked: true },
    },
  ];
  return (
    <Section name="Checkbox">
      <Row label="States">
        {samples.map(({ label, state, props }) => (
          <LabelledControl key={state} label={label} state={`checkbox/${state}`}>
            {(id) => <Checkbox id={id} {...props} />}
          </LabelledControl>
        ))}
      </Row>
    </Section>
  );
}

function SwitchSection() {
  const samples: {
    label: string;
    state: string;
    props: React.ComponentProps<typeof Switch> & ForcedStateProps;
  }[] = [
    { label: 'Off', state: 'off', props: {} },
    { label: 'On', state: 'on', props: { defaultChecked: true } },
    { label: 'Focus', state: 'focus', props: forced('focus-visible') },
    { label: 'Disabled off', state: 'disabled-off', props: { disabled: true } },
    { label: 'Disabled on', state: 'disabled-on', props: { disabled: true, defaultChecked: true } },
    { label: 'Invalid', state: 'invalid', props: { 'aria-invalid': true } },
  ];
  return (
    <Section name="Switch">
      <Row label="States">
        {samples.map(({ label, state, props }) => (
          <LabelledControl key={state} label={label} state={`switch/${state}`}>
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
          <Slider
            value={value}
            onValueChange={setValue}
            aria-label="Opacity"
            {...sid('slider/single')}
          />
        </Row>
        <Row label="Range">
          <Slider
            defaultValue={[20, 70]}
            thumbLabels={['Minimum year', 'Maximum year']}
            {...sid('slider/range')}
          />
        </Row>
        <Row label="Disabled">
          <Slider defaultValue={[60]} disabled aria-label="Disabled" {...sid('slider/disabled')} />
        </Row>
        <Row label="Thumb hover, thumb focus">
          <div className="flex w-full flex-col gap-4">
            <div {...forced('hover')} {...sid('slider/thumb-hover')}>
              <Slider defaultValue={[30]} aria-label="Hover" />
            </div>
            <div {...forced('focus-visible')} {...sid('slider/thumb-focus')}>
              <Slider defaultValue={[70]} aria-label="Focus" />
            </div>
          </div>
        </Row>
        <Row label="Vertical">
          <div className="h-32" {...sid('slider/vertical')}>
            <Slider defaultValue={[50]} orientation="vertical" aria-label="Elevation" />
          </div>
        </Row>
      </div>
    </Section>
  );
}

function TabsSection() {
  return (
    <Section name="Tabs">
      <Row label="Selected, rest, disabled (arrow keys move), panel">
        <Tabs defaultValue="layers" className="w-full max-w-sm">
          <TabsList aria-label="Panels">
            <TabsTrigger value="layers" {...sid('tabs/selected')}>
              Layers
            </TabsTrigger>
            <TabsTrigger value="tools" {...sid('tabs/rest')}>
              Tools
            </TabsTrigger>
            <TabsTrigger value="off" disabled {...sid('tabs/disabled')}>
              Off
            </TabsTrigger>
          </TabsList>
          <TabsContent value="layers" className="text-small" {...sid('tabs/panel')}>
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
            <span className={tabsTriggerClass} {...forced('hover')} {...sid('tabs/hover')}>
              Hover
            </span>
            <span className={tabsTriggerClass} {...forced('focus-visible')} {...sid('tabs/focus')}>
              Focus
            </span>
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

function BadgeSection() {
  const variants: NonNullable<BadgeProps['variant']>[] = [
    'default',
    'secondary',
    'destructive',
    'outline',
  ];
  return (
    <Section name="Badge">
      <Row label="Variants, with icon, as a link (rest, hover, focus)">
        {variants.map((variant) => (
          <Badge key={variant} variant={variant} {...sid(`badge/${variant}`)}>
            {variant}
          </Badge>
        ))}
        <Badge variant="secondary" {...sid('badge/with-icon')}>
          <Check aria-hidden="true" />
          Verified
        </Badge>
        <Badge asChild variant="outline">
          <a href="#gallery-top" {...sid('badge/link')}>
            Link badge
          </a>
        </Badge>
        <Badge asChild variant="outline">
          <a href="#gallery-top" {...forced('hover')} {...sid('badge/link-hover')}>
            Link hover
          </a>
        </Badge>
        <Badge asChild variant="outline">
          <a href="#gallery-top" {...forced('focus-visible')} {...sid('badge/link-focus')}>
            Link focus
          </a>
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
            <Button type="button" variant="outline" {...sid('dialog/trigger')}>
              Open dialog
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Share view</DialogTitle>
              <DialogDescription>Anyone with the link can open this view.</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Input aria-label="Link" readOnly defaultValue="https://app.mapx.org/view/abc" />
              <ul className="flex list-disc flex-col gap-1 ps-5">
                <li>The link opens MapX at this view, in its project.</li>
                <li>People without access to the project see the view only if it is public.</li>
                <li>The map position and the active views are kept in the link.</li>
                <li>Links stay valid when the view is edited; deleted views open the project.</li>
                <li>Share links of story maps open the story at its first step.</li>
              </ul>
            </DialogBody>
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
      <Row label="Open (static preview, without scrim; close button focused in the second)">
        <Specimen>
          {(['open', 'close-focus'] as const).map((state) => (
            <div
              key={state}
              className={cn(dialogContentClass, staticDialog)}
              {...sid(`dialog/${state}`)}>
              <div className="flex flex-col gap-1 border-b border-input px-10 py-2.5 text-center">
                <p className="text-body">Share view</p>
                <p className="text-small text-muted-foreground">
                  Anyone with the link can open this view.
                </p>
              </div>
              <div className="px-4 py-3 text-small">The link opens the map at this view.</div>
              <div className="flex justify-start gap-2 border-t border-input px-3 py-2">
                <span className={buttonVariants({ variant: 'outline' })}>Cancel</span>
                <span className={buttonVariants()}>Copy link</span>
              </div>
              <span
                className={dialogCloseClass}
                {...forced(state === 'close-focus' ? 'focus-visible' : undefined)}>
                <X />
              </span>
            </div>
          ))}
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
            <Button type="button" variant="outline" {...sid('popover/trigger')}>
              <Info aria-hidden="true" />
              Open popover
            </Button>
          </PopoverTrigger>
          <PopoverContent aria-label="Layer details" className="flex flex-col gap-2">
            <p className="text-small">Forest cover</p>
            <p className="text-small text-muted-foreground">Tree canopy above 30 %, 2020.</p>
            <Button type="button" size="sm" variant="secondary" className="self-start">
              Zoom to layer
            </Button>
          </PopoverContent>
        </Popover>
      </Row>
      <Row label="Open (static preview)">
        <Specimen>
          <div className={cn(popoverContentClass, 'flex flex-col gap-2')} {...sid('popover/open')}>
            <p className="text-small">Forest cover</p>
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
            <IconButton aria-label="Notifications" variant="outline" {...sid('tooltip/trigger')}>
              <Bell />
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>Notifications (N)</TooltipContent>
        </Tooltip>
      </Row>
      <Row label="Shown (static preview)">
        <Specimen>
          <div className={tooltipContentClass} {...sid('tooltip/shown')}>
            Notifications (N)
          </div>
        </Specimen>
      </Row>
    </Section>
  );
}

/** Indicator slot of a checkbox or radio menu item, as in dropdown-menu.tsx. */
const indicatorItem = cn(menuItemClass, 'ps-8');
const indicator = 'pointer-events-none absolute start-2 flex size-3.5 items-center justify-center';

function MenuSection() {
  const [legend, setLegend] = useState(true);
  const [unit, setUnit] = useState('km');
  return (
    <Section name="Menu">
      <Row label="Open on demand (items, checkbox, radio, submenu, disabled, destructive)">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="outline" {...sid('menu/trigger')}>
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
      <Row label="Open (static preview): every item kind and state">
        <Specimen>
          <div className={cn(menuContentClass, 'w-56')}>
            <div className="px-2 py-1.5 text-small" {...sid('menu/open/label')}>
              View
            </div>
            <div className={menuItemClass} {...sid('menu/open/item')}>
              Zoom to layer
            </div>
            <div className={menuItemClass} data-highlighted="" {...sid('menu/open/highlighted')}>
              Rename
            </div>
            <div className={menuItemClass} data-disabled="" {...sid('menu/open/disabled')}>
              Export
            </div>
            <div className={menuItemClass} {...sid('menu/open/shortcut')}>
              Search
              <span className="ms-auto text-meta tracking-widest text-muted-foreground">S</span>
            </div>
            <div className={indicatorItem} {...sid('menu/open/checkbox-checked')}>
              <span className={indicator}>
                <Check className="size-4" />
              </span>
              Legend
            </div>
            <div className={indicatorItem} {...sid('menu/open/radio-selected')}>
              <span className={indicator}>
                <Circle className="size-2 fill-current" />
              </span>
              Kilometres
            </div>
            <div className={menuItemClass} {...sid('menu/open/sub-trigger')}>
              More
              <ChevronRight className="ms-auto size-4 rtl:rotate-180" />
            </div>
            <div className="-mx-1 my-1 h-px bg-border" {...sid('menu/open/separator')} />
            <div
              className={menuItemClass}
              data-variant="destructive"
              {...sid('menu/open/destructive')}>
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
        <div className="flex flex-wrap gap-3" {...sid('toast/trigger')}>
          <Button
            type="button"
            variant="outline"
            onClick={() => toast({ title: 'View saved', description: 'Forest cover, 2020' })}>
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
            }>
            Toast with action
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              toast({
                title: 'Upload failed',
                description: 'The file is too large.',
                variant: 'destructive',
              })
            }>
            Destructive toast
          </Button>
        </div>
      </Row>
      <Row label="Shown (static preview): default, destructive, with action, action hover, close focus">
        <Specimen className="flex-col">
          <ToastPreview state="default" title="View saved" description="Forest cover, 2020" />
          <ToastPreview
            state="destructive"
            title="Upload failed"
            description="The file is too large."
          />
          <ToastPreview state="with-action" title="Layer removed" action />
          <ToastPreview state="action-hover" title="Layer removed" action />
          <ToastPreview state="close-focus" title="View saved" description="Forest cover, 2020" />
        </Specimen>
      </Row>
    </Section>
  );
}

function ToastPreview({
  state,
  title,
  description,
  action,
}: {
  state: 'default' | 'destructive' | 'with-action' | 'action-hover' | 'close-focus';
  title: string;
  description?: string;
  action?: boolean;
}) {
  const variant = state === 'destructive' ? 'destructive' : 'default';
  return (
    <div
      data-variant={variant}
      className={cn(toastVariants({ variant }), 'w-80')}
      {...sid(`toast/${state}`)}>
      <div className="grid gap-1">
        <p className="text-small">{title}</p>
        {description && <p className="text-small">{description}</p>}
      </div>
      {action && (
        <span
          className={toastActionClass}
          {...forced(state === 'action-hover' ? 'hover' : undefined)}>
          Undo
        </span>
      )}
      <span
        className={toastCloseClass}
        {...forced(state === 'close-focus' ? 'focus-visible' : undefined)}>
        <X className="size-4" />
      </span>
    </div>
  );
}

function PanelSection() {
  return (
    <Section name="Panel">
      <div className="grid gap-3 sm:grid-cols-2">
        <Panel title="About" headingLevel={4} {...sid('panel/static')}>
          <p className="text-small text-muted-foreground">Static panel.</p>
        </Panel>
        <Panel
          title="Layers"
          headingLevel={4}
          actions={
            <IconButton aria-label="Add layer" size="sm">
              <Plus />
            </IconButton>
          }
          {...sid('panel/actions')}>
          <p className="text-small text-muted-foreground">Static panel with an action.</p>
        </Panel>
        <Panel title="Legend" headingLevel={4} collapsible {...sid('panel/collapsible-open')}>
          <p className="text-small text-muted-foreground">Collapsible, open.</p>
        </Panel>
        <Panel
          title="Filters"
          headingLevel={4}
          collapsible
          defaultOpen={false}
          {...sid('panel/collapsible-closed')}>
          <p className="text-small text-muted-foreground">Collapsible, closed.</p>
        </Panel>
        <div {...forced('focus-visible')} {...sid('panel/toggle-focus')}>
          <Panel title="Styles" headingLevel={4} collapsible>
            <p className="text-small text-muted-foreground">Collapsible, toggle focused.</p>
          </Panel>
        </div>
      </div>
    </Section>
  );
}

type SplitterState = 'rest' | 'hover' | 'active' | 'focus' | 'min' | 'max';

/** A pane and its splitter; arrow keys and drag resize the live samples. */
function SplitterSample({ state }: { state: SplitterState }) {
  const pane = useId();
  const [width, setWidth] = useState(state === 'min' ? 96 : state === 'max' ? 192 : 144);
  const force =
    state === 'hover'
      ? 'hover'
      : state === 'active'
        ? 'active'
        : state === 'focus'
          ? 'focus-visible'
          : undefined;
  return (
    <div className="flex h-24 items-stretch rounded-lg border bg-muted p-1">
      <div
        id={pane}
        style={{ width }}
        className="rounded-md border bg-card p-2 text-meta text-muted-foreground">
        {state}
      </div>
      <Splitter
        aria-label={`Resize ${state} pane`}
        controls={pane}
        side="start"
        min={96}
        max={192}
        step={8}
        value={width}
        onValueChange={setWidth}
        {...forced(force)}
        {...sid(`splitter/${state}`)}
      />
    </div>
  );
}

/** Click alternative to dragging (WCAG 2.5.7), as in a panel header. */
function SplitterButtonsSample({ atMax }: { atMax: boolean }) {
  const pane = useId();
  const [width, setWidth] = useState(atMax ? 192 : 144);
  return (
    <div
      className="flex items-center gap-2 rounded-lg border bg-muted p-1"
      {...sid(atMax ? 'splitter/buttons-at-max' : 'splitter/buttons')}>
      <div
        id={pane}
        style={{ width }}
        className="rounded-md border bg-card p-2 text-meta text-muted-foreground">
        {width} px
      </div>
      <SplitterButtons
        controls={pane}
        value={width}
        min={96}
        max={192}
        step={24}
        onValueChange={setWidth}
        narrowerLabel={atMax ? 'Make maximum pane narrower' : 'Make pane narrower'}
        widerLabel={atMax ? 'Make maximum pane wider' : 'Make pane wider'}
      />
    </div>
  );
}

function SplitterSection() {
  return (
    <Section name="Splitter">
      <Row label="Rest, hover, active (dragging), focus, at minimum, at maximum">
        {(['rest', 'hover', 'active', 'focus', 'min', 'max'] as const).map((state) => (
          <SplitterSample key={state} state={state} />
        ))}
      </Row>
      <Row label="Narrower and wider buttons: single-pointer alternative; wider disabled at maximum">
        <SplitterButtonsSample atMax={false} />
        <SplitterButtonsSample atMax />
      </Row>
    </Section>
  );
}

/** All component sections for the current theme scope. */
export function Specimens() {
  return (
    <div className="flex flex-col gap-6">
      <GrammarSections />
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
      <SplitterSection />
    </div>
  );
}
