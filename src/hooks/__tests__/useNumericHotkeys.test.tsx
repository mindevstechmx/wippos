import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { useNumericHotkeys } from '../useNumericHotkeys';

const Harness: React.FC = () => {
    const [value, setValue] = React.useState('');
    const [enterCount, setEnterCount] = React.useState(0);

    useNumericHotkeys({
        enabled: true,
        onAppendDigit: digit => setValue(prev => `${prev}${digit}`),
        onDecimal: () => setValue(prev => prev.includes('.') ? prev : `${prev || '0'}.`),
        onBackspace: () => setValue(prev => prev.slice(0, -1)),
        onClear: () => setValue(''),
        onEnter: () => setEnterCount(prev => prev + 1),
    });

    return (
        <div>
            <div data-testid="value">{value}</div>
            <div data-testid="enter-count">{enterCount}</div>
            <input data-testid="native-input" defaultValue="" />
        </div>
    );
};

describe('useNumericHotkeys', () => {
    it('append digits, decimal, backspace and enter', () => {
        render(<Harness />);

        fireEvent.keyDown(window, { key: '1', code: 'Digit1' });
        fireEvent.keyDown(window, { key: '2', code: 'Numpad2' });
        fireEvent.keyDown(window, { key: '.', code: 'NumpadDecimal' });
        fireEvent.keyDown(window, { key: '3', code: 'Digit3' });

        expect(screen.getByTestId('value').textContent).toBe('12.3');

        fireEvent.keyDown(window, { key: 'Backspace' });
        expect(screen.getByTestId('value').textContent).toBe('12.');

        fireEvent.keyDown(window, { key: 'Enter' });
        expect(screen.getByTestId('enter-count').textContent).toBe('1');
    });

    it('no intercepta cuando input está enfocado', () => {
        render(<Harness />);

        const input = screen.getByTestId('native-input');
        input.focus();

        fireEvent.keyDown(input, { key: '7', code: 'Digit7' });
        fireEvent.keyDown(input, { key: 'Enter' });

        expect(screen.getByTestId('value').textContent).toBe('');
        expect(screen.getByTestId('enter-count').textContent).toBe('0');
    });
});
