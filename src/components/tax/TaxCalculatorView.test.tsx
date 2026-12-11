import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../../lib/i18n';
import { calculateIrishTax2026, DEFAULT_TAX_INPUTS } from '../../lib/irishTax2026';
import { TaxCalculatorView } from './TaxCalculatorView';

const euro = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

function takeHomeRow() {
  return within(screen.getByRole('table')).getByRole('row', { name: new RegExp(i18n.t('tax.takeHome'), 'i') });
}

describe('TaxCalculatorView', () => {
  it('updates annual and monthly take-home from the gross income control', () => {
    render(<TaxCalculatorView />);
    const initialPay = calculateIrishTax2026(DEFAULT_TAX_INPUTS).annualNetPay;
    expect(within(takeHomeRow()).getByText(euro.format(initialPay))).toBeInTheDocument();

    fireEvent.change(screen.getByRole('slider', { name: i18n.t('tax.employmentIncome') }), { target: { value: '80000' } });
    const updatedPay = calculateIrishTax2026({ ...DEFAULT_TAX_INPUTS, employmentIncome: 80_000 }).annualNetPay;
    expect(updatedPay).not.toBe(initialPay);
    expect(within(takeHomeRow()).getByText(euro.format(updatedPay))).toBeInTheDocument();
    expect(within(takeHomeRow()).getByText(euro.format(updatedPay / 12))).toBeInTheDocument();

    const periods = within(screen.getByRole('group', { name: i18n.t('tax.periodSelector') }));
    const monthly = periods.getByRole('button', { name: i18n.t('tax.monthly') });
    expect(monthly).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(monthly);
    expect(monthly).toHaveAttribute('aria-pressed', 'true');
    expect(periods.getByRole('button', { name: i18n.t('tax.annual') })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows partner inputs and household comparisons only for joint filing with partner income', () => {
    render(<TaxCalculatorView />);
    const partner = () => screen.queryByRole('slider', { name: i18n.t('tax.partnerIncome') });
    expect(partner()).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'marriedJoint' } });
    expect(partner()).toBeInTheDocument();
    fireEvent.change(partner()!, { target: { value: '40000' } });
    expect(screen.getAllByText(i18n.t('tax.householdTakeHome'))).toHaveLength(3);

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'marriedSeparate' } });
    expect(partner()).not.toBeInTheDocument();
    expect(screen.queryByText(i18n.t('tax.householdTakeHome'))).not.toBeInTheDocument();
  });

  it('locks contractor benefits to the permanent package and restores custom values when unlocked', () => {
    render(<TaxCalculatorView />);
    const health = screen.getByRole('slider', { name: i18n.t('tax.health') });
    const pension = screen.getByRole('slider', { name: i18n.t('tax.contractPension') });
    fireEvent.change(health, { target: { value: '1800' } });
    fireEvent.change(pension, { target: { value: '2500' } });
    const matchPackage = screen.getByRole('checkbox', { name: i18n.t('tax.matchPermanentPackage') });

    fireEvent.click(matchPackage);
    expect(health).toBeDisabled();
    expect(pension).toBeDisabled();
    expect(health).toHaveValue(String(DEFAULT_TAX_INPUTS.taxableBenefits));
    expect(pension).toHaveValue(String(DEFAULT_TAX_INPUTS.pensionContribution));

    fireEvent.click(matchPackage);
    expect(health).toBeEnabled();
    expect(pension).toBeEnabled();
    expect(health).toHaveValue('1800');
    expect(pension).toHaveValue('2500');
  });
});
