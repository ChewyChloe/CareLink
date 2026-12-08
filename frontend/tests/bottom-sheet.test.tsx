import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { BottomSheet } from '../src/components/ui';

function Form() {
  const [name, setName] = useState('');
  return (
    <BottomSheet open title="新增寶寶" onClose={() => {}}>
      <input aria-label="稱呼" value={name} onChange={(e) => setName(e.target.value)} />
    </BottomSheet>
  );
}

describe('bottom sheet', () => {
  it('keeps the keyboard on the field while typing', async () => {
    render(<Form />);
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    const input = screen.getByLabelText('稱呼') as HTMLInputElement;
    input.focus();
    fireEvent.change(input, { target: { value: '湯' } });
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    fireEvent.change(input, { target: { value: '湯圓' } });
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('湯圓');
  });
});
