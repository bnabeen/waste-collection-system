import { useState } from 'react';

import { OptionSheet } from './OptionSheet';
import { SelectField } from './TextField';

type Props = {
  label: string;
  value?: string;
  placeholder: string;
  options: readonly string[];
  onChange: (value: string) => void;
  error?: string;
};

/** SelectField that opens an OptionSheet. */
export function PickerField({ label, value, placeholder, options, onChange, error }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SelectField label={label} value={value} placeholder={placeholder} onPress={() => setOpen(true)} error={error} />
      <OptionSheet visible={open} title={label} options={options} value={value} onSelect={onChange} onClose={() => setOpen(false)} />
    </>
  );
}
