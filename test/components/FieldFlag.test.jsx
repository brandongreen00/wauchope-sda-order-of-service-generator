// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import FieldFlag, { describedBy, flagId, suggestionText } from '../../src/components/FieldFlag.jsx';

afterEach(cleanup);

describe('FieldFlag', () => {
  it('renders nothing without flags or suggestions', () => {
    const { container } = render(<FieldFlag path="people.av" fx={{ flags: {}, suggestions: [] }} />);
    expect(container).toBeEmptyDOMElement();
    expect(describedBy({ flags: {}, suggestions: [] }, 'people.av')).toBeUndefined();
  });

  it('check flag: words, an id for aria-describedby, and a "Looks right" tap', () => {
    const onDismissFlag = vi.fn();
    const fx = { flags: { 'people.av': [{ kind: 'uncertain', text: 'Check this name' }] }, onDismissFlag };
    const { container } = render(<FieldFlag path="people.av" fx={fx} />);
    expect(container.firstChild.id).toBe(flagId('people.av'));
    expect(describedBy(fx, 'people.av')).toBe(container.firstChild.id);
    expect(screen.getByText(/Check:/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Looks right: AV' }));
    expect(onDismissFlag).toHaveBeenCalledWith('people.av');
  });

  it('info flag: no tap', () => {
    render(<FieldFlag path="hymns.closing" fx={{ flags: { 'hymns.closing': [{ kind: 'info', text: 'To be chosen by the music team' }] } }} />);
    expect(screen.getByText(/To be chosen by the music team/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('suggestion: "Newer email says #305 Trust and Obey" with Apply', () => {
    const onApplySuggestion = vi.fn();
    const fx = { suggestions: [{ path: 'hymns.closing', value: { number: 305, title: 'Trust and Obey' } }], onApplySuggestion };
    render(<FieldFlag path="hymns.closing" fx={fx} />);
    expect(screen.getByText(/Newer email says #305 Trust and Obey/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Apply: Closing Hymn' }));
    expect(onApplySuggestion).toHaveBeenCalledWith('hymns.closing');
    expect(suggestionText(fx.suggestions[0])).toBe('Newer email says #305 Trust and Obey');
  });

  it('flag text with markup is plain text', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const { container } = render(<FieldFlag path="people.av" fx={{ flags: { 'people.av': [{ kind: 'uncertain', text: evil }] } }} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain(evil);
  });
});
