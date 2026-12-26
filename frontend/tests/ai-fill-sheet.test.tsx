import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AiFillSheet, toSubmission } from '../src/features/entry/AiFillSheet';

const entry = (event_type: string, payload: Record<string, any>) => ({ event_type, occurred_at: '2026-12-08T02:00:00.000Z', temporal_status: 'ACTUAL' as const, payload, needs: [], heard: '' });

describe('AI fill sheet: diaper, temperature, medicine and more', () => {
  it('asks for what was not said and saves it once filled', async () => {
    const onSave = vi.fn(async () => {});
    render(<AiFillSheet result={{ transcript: '10點換尿布，餵藥', entries: [entry('DIAPER', {}), entry('MEDICATION', { medication_name: '退燒藥' })], manual: [] }}
      childName="小葵" manualLabels={[]} onClose={() => {}} onSave={onSave} onDone={() => {}} onManual={() => {}} />);
    expect(screen.getByText('請填寫尿布狀況')).toBeTruthy();
    expect(screen.getByText('請填寫劑量')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '便便' }));
    fireEvent.change(screen.getByLabelText('劑量'), { target: { value: '5ml' } });
    const save = screen.getByRole('button', { name: '記錄這 2 筆' }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
  });

  it('says when the numbers in a voice note are in doubt, and what else they might be', () => {
    const sheet = (numbersApart: any) => <AiFillSheet result={{ transcript: '體溫37度8', entries: [entry('TEMPERATURE', { value_celsius: 37.8 })], manual: [], fromVoice: true, numbersApart }}
      childName="小葵" manualLabels={[]} onClose={() => {}} onSave={async () => {}} onDone={() => {}} onManual={() => {}} />;
    const { rerender } = render(sheet({ used: ['37.8'], other: ['37.5'] }));
    expect(screen.getByText(/數字聽得不太確定.*37\.5/)).toBeTruthy();
    rerender(sheet(null));
    expect(screen.queryByText(/數字聽得不太確定/)).toBeNull();
  });

  it('sends numbers as numbers and the medicine time', () => {
    const row = { ...entry('TEMPERATURE', { value_celsius: '37.5' }), keep: true, time: '10:00', amount: '', description: '' };
    expect(toSubmission(row).payload).toEqual({ value_celsius: 37.5 });
    const med = { ...entry('MEDICATION', { medication_name: ' 退燒藥 ', dosage_text: '5ml' }), keep: true, time: '12:00', amount: '', description: '' };
    expect(toSubmission(med).payload).toEqual({ medication_name: '退燒藥', dosage_text: '5ml', administered_at: '12:00' });
  });
});
