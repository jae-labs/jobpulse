import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../../lib/i18n';
import { calculateIrishTax2026, DEFAULT_TAX_INPUTS } from '../../lib/irishTax2026';
import { TaxCalculatorView } from './TaxCalculatorView';

const euro = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

function takeHomeRow() {
  return within(screen.getByRole('table')).getByRole('row', { name: new RegExp(i18n.t('tax.takeHome'), 'i') });
}

function slider(key: string) {
  // A label can also include a hint button and the displayed amount.
  const label = screen.getByText(i18n.t(key)).closest('label');
  if (!label) throw new Error('Expected the slider to have a visible label');
  return within(label).getByRole('slider');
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

  it('keeps monthly benefit and pension controls in sync with the annual breakdown', () => {
    render(<TaxCalculatorView />);
    for (const [key, value] of [
      ['tax.bonus', '5000'],
      ['tax.taxableBenefitsMonthly', '250'],
      ['tax.otherIncome', '3000'],
      ['tax.rentalIncome', '6000'],
      ['tax.age', '45'],
      ['tax.pensionContribution', '1600'],
    ]) {
      fireEvent.change(slider(key), { target: { value } });
    }
    const expected = calculateIrishTax2026({ ...DEFAULT_TAX_INPUTS,
      bonus: 5_000, taxableBenefits: 3_000, otherIncome: 3_000,
      rentalIncome: 6_000, age: 45, pensionContribution: 19_200,
    });
    const table = within(screen.getByRole('table'));
    const cash = table.getByRole('row', { name: new RegExp(i18n.t('tax.cashIncome'), 'i') });
    expect(within(cash).getByText(euro.format(expected.cashIncome))).toBeInTheDocument();
    expect(within(takeHomeRow()).getByText(euro.format(expected.annualNetPay))).toBeInTheDocument();
    expect(within(takeHomeRow()).getByText(euro.format(expected.annualNetPay / 12))).toBeInTheDocument();
  });

  it('updates joint take-home when partner PAYE status and pension inputs change', () => {
    render(<TaxCalculatorView />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'marriedJoint' } });
    fireEvent.change(slider('tax.partnerIncome'), { target: { value: '54000' } });
    fireEvent.change(slider('tax.partnerAge'), { target: { value: '46' } });
    fireEvent.change(slider('tax.partnerPensionContribution'), { target: { value: '1200' } });
    const before = calculateIrishTax2026({ ...DEFAULT_TAX_INPUTS,
      filingStatus: 'marriedJoint', partnerEmploymentIncome: 54_000, partnerAge: 46,
      partnerPensionContribution: 14_400,
    });
    expect(within(takeHomeRow()).getByText(euro.format(before.annualNetPay))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: i18n.t('tax.partnerPaye') }));
    const after = calculateIrishTax2026({ ...DEFAULT_TAX_INPUTS,
      filingStatus: 'marriedJoint', partnerEmploymentIncome: 54_000, partnerAge: 46,
      partnerPensionContribution: 14_400, partnerPaye: false,
    });
    expect(after.annualNetPay).not.toBe(before.annualNetPay);
    expect(within(takeHomeRow()).getByText(euro.format(after.annualNetPay))).toBeInTheDocument();
  });

  it('shows partner pension in the breakdown and chart only while filing jointly', () => {
    render(<TaxCalculatorView />);
    const filing = screen.getByRole('combobox');
    const partnerKey = 'tax.partnerPensionContribution';
    const pensionLabel = i18n.t('tax.pension');
    const row = () => within(screen.getByRole('table')).getByText(pensionLabel, { exact: true }).closest('tr')!;

    fireEvent.change(slider('tax.pensionContribution'), { target: { value: '800' } });
    fireEvent.change(filing, { target: { value: 'marriedJoint' } });
    fireEvent.change(slider('tax.partnerIncome'), { target: { value: '54000' } });
    fireEvent.change(slider(partnerKey), { target: { value: '1200' } });

    function expectDisplayedPension(annual: number) {
      expect(within(row()).getByText(euro.format(-annual))).toBeInTheDocument();
      expect(screen.getAllByText(euro.format(-annual), { exact: true })).toHaveLength(2);
      fireEvent.click(screen.getByRole('button', { name: new RegExp(pensionLabel, 'i') }));
      expect(screen.getByText((text, element) =>
        text === euro.format(annual) && element?.previousElementSibling?.textContent === pensionLabel)).toBeInTheDocument();
    }

    expectDisplayedPension(24_000);
    for (const filingStatus of ['marriedSeparate', 'single']) {
      fireEvent.change(filing, { target: { value: filingStatus } });
      expect(screen.queryByRole('slider', { name: i18n.t(partnerKey) })).not.toBeInTheDocument();
      expectDisplayedPension(9_600);
    }

    fireEvent.change(filing, { target: { value: 'marriedJoint' } });
    expect(slider(partnerKey)).toHaveValue('1200');
    expectDisplayedPension(24_000);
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
