import { describe, expect, it } from 'vitest';
import { calculateIrishTax2026, DEFAULT_TAX_INPUTS } from './irish-tax2026';

describe('calculateIrishTax2026', () => {
  it('applies the 2026 single income tax band and PAYE credits', () => {
    const result = calculateIrishTax2026({ ...DEFAULT_TAX_INPUTS, employmentIncome: 44_000 });
    expect(result.standardRateTax).toBe(8_800);
    expect(result.higherRateTax).toBe(0);
    expect(result.incomeTax).toBe(4_800);
  });

  it('adds a jointly assessed spouse band transfer only up to €35,000', () => {
    const result = calculateIrishTax2026({
      ...DEFAULT_TAX_INPUTS,
      filingStatus: 'marriedJoint',
      employmentIncome: 70_000,
      partnerEmploymentIncome: 50_000,
    });
    expect(result.standardBand).toBe(88_000);
  });

  it('caps pension relief at the age-related earnings limit', () => {
    const result = calculateIrishTax2026({
      ...DEFAULT_TAX_INPUTS,
      age: 35,
      employmentIncome: 100_000,
      pensionContribution: 50_000,
    });
    expect(result.pensionReliefEligible).toBe(20_000);
  });

  it('applies a joint-assessment partner pension against that partner’s own age and earnings limit', () => {
    const result = calculateIrishTax2026({
      ...DEFAULT_TAX_INPUTS,
      filingStatus: 'marriedJoint',
      partnerEmploymentIncome: 100_000,
      partnerAge: 35,
      partnerPensionContribution: 50_000,
    });
    expect(result.partnerPensionReliefEligible).toBe(20_000);
    expect(result.annualNetPay).toBeLessThan(calculateIrishTax2026({
      ...DEFAULT_TAX_INPUTS,
      filingStatus: 'marriedJoint',
      partnerEmploymentIncome: 100_000,
    }).annualNetPay);
  });

  it('keeps non-cash benefits and stock gains in their distinct annual totals', () => {
    const inputs = {
      ...DEFAULT_TAX_INPUTS,
      employmentIncome: 60_000,
      bonus: 4_000,
      otherIncome: 3_000,
      rentalIncome: 6_000,
      pensionContribution: 2_400,
    };
    const baseline = calculateIrishTax2026(inputs);
    const benefits = 2_400;
    const withBenefits = calculateIrishTax2026({ ...inputs, taxableBenefits: benefits });

    expect(withBenefits.cashIncome).toBe(baseline.cashIncome);
    expect(withBenefits.taxableIncome - baseline.taxableIncome).toBe(benefits);
    expect(withBenefits.annualNetPay).toBeLessThan(baseline.annualNetPay);

    const gains = 7_000;
    const withGains = calculateIrishTax2026({ ...inputs, taxableBenefits: benefits, stockGains: gains });
    expect(withGains.cashIncome - withBenefits.cashIncome).toBe(gains);
    expect(withGains.taxableIncome).toBe(withBenefits.taxableIncome);
    expect(withGains.incomeTax).toBe(withBenefits.incomeTax);
    expect(withGains.usc).toBe(withBenefits.usc);
    expect(withGains.cgt).toBeGreaterThan(withBenefits.cgt);
    expect(withGains.annualNetPay - withBenefits.annualNetPay).toBeCloseTo(gains - (withGains.cgt - withBenefits.cgt));
  });

});
