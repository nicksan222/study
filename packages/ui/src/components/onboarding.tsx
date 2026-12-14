import { BackIcon, NextIcon, PageIcon, AttachmentIcon, EditIcon } from '@study/icons';
import { useId, useRef } from 'react';
import type { ReactNode } from 'react';

import { Button } from './button.tsx';
import { Dialog, DialogPopup, DialogTitle, DialogDescription } from './dialog.tsx';
import { Input } from './input.tsx';
import type { InputProps } from './input.tsx';
import { Label } from './label.tsx';
import { RichNoteContent } from './rich-note.tsx';
import { StudyBrand } from './study-brand.tsx';

/** A focused, keyboard-accessible welcome with a stable reading and action area. */
export function Onboarding({
  open,
  appName,
  title,
  description,
  visual,
  steps,
  step,
  backLabel,
  nextLabel,
  skipLabel,
  closeLabel,
  pending,
  error,
  onBack,
  onNext,
  onClose
}: {
  open: boolean;
  appName: string;
  title: string;
  description: string;
  visual: ReactNode;
  steps: readonly string[];
  step: number;
  backLabel: string;
  nextLabel: string;
  skipLabel: string;
  closeLabel: string;
  pending: boolean;
  error?: string;
  onBack: () => void;
  onNext?: () => void;
  onClose: () => void;
}) {
  const popup = useRef<HTMLDivElement>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value && !pending) onClose();
      }}
    >
      <DialogPopup
        ref={popup}
        initialFocus={popup}
        className="ui-onboarding"
        backdropClassName="ui-onboarding-backdrop"
        closeLabel={closeLabel}
        showCloseButton={false}
        bottomStickOnMobile={false}
      >
        <div className="ui-onboarding-top">
          <StudyBrand name={appName} />
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {skipLabel}
          </Button>
        </div>
        <div className="ui-onboarding-content" key={step}>
          <div className="ui-onboarding-copy">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
          <div className="ui-onboarding-visual">{visual}</div>
        </div>
        {error && (
          <p className="ui-onboarding-error" role="alert">
            {error}
          </p>
        )}
        <div className="ui-onboarding-footer">
          <ol className="ui-onboarding-progress">
            {steps.map((label, index) => (
              <li
                key={label}
                aria-current={index === step ? 'step' : undefined}
                data-complete={index < step}
              >
                <span className="sr-only">{label}</span>
              </li>
            ))}
          </ol>
          <div className="ui-onboarding-actions">
            {step > 0 && (
              <Button variant="ghost" onClick={onBack} disabled={pending}>
                <BackIcon />
                {backLabel}
              </Button>
            )}
            <Button onClick={onNext} disabled={!onNext}>
              {nextLabel}
              <NextIcon />
            </Button>
          </div>
        </div>
      </DialogPopup>
    </Dialog>
  );
}

/** A minimal sample using the same note renderer as the real notebook. */
export function OnboardingNotebook({
  label,
  note,
  file
}: {
  label: string;
  note: string;
  file: string;
}) {
  return (
    <div className="ui-onboarding-notebook">
      <header>
        <PageIcon aria-hidden="true" />
        <span>{label}</span>
      </header>
      <div className="ui-onboarding-notebook-page">
        <RichNoteContent value={note} />
        <div className="ui-onboarding-file">
          <AttachmentIcon aria-hidden="true" />
          {file}
        </div>
      </div>
    </div>
  );
}

export function OnboardingSetup({ children }: { children: ReactNode }) {
  return <div className="ui-onboarding-setup">{children}</div>;
}

export function OnboardingUsernameField({
  label,
  ...props
}: Pick<InputProps, 'value' | 'onValueChange' | 'aria-invalid' | 'disabled'> & { label: string }) {
  return (
    <div className="ui-onboarding-username">
      <Input
        aria-label={label}
        {...props}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
      />
      <EditIcon aria-hidden="true" />
    </div>
  );
}

/** Names the first subject, with one-tap suggestions and a note that it can change later. */
export function OnboardingSubjectField({
  label,
  placeholder,
  value,
  suggestionsLabel,
  suggestions,
  hint,
  disabled,
  onValueChange
}: {
  label: string;
  placeholder: string;
  value: string;
  suggestionsLabel: string;
  suggestions: readonly string[];
  hint: string;
  disabled?: boolean;
  onValueChange: (value: string) => void;
}) {
  const id = useId();

  return (
    <div className="ui-onboarding-subject-field">
      <div className="ui-onboarding-field">
        <Label htmlFor={id}>{label}</Label>
        <Input
          id={id}
          size="lg"
          value={value}
          placeholder={placeholder}
          maxLength={100}
          autoComplete="off"
          disabled={disabled}
          onValueChange={onValueChange}
        />
      </div>
      <div className="ui-onboarding-suggestions" role="group" aria-label={suggestionsLabel}>
        <span aria-hidden="true">{suggestionsLabel}</span>
        {suggestions.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="ui-onboarding-suggestion"
            aria-pressed={value === suggestion}
            disabled={disabled}
            onClick={() => onValueChange(suggestion)}
          >
            {suggestion}
          </button>
        ))}
      </div>
      <p className="ui-onboarding-hint">{hint}</p>
    </div>
  );
}
