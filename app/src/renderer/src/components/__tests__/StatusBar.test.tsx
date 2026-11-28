import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusBar } from '../StatusBar';

describe('StatusBar (renderer test-environment smoke test)', () => {
  it('renders its message in the DOM', () => {
    render(<StatusBar message="Ready to render" type="success" />);
    expect(screen.getByText('Ready to render')).toBeInTheDocument();
  });
});
