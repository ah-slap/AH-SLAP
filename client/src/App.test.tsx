import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from './App';

describe('App routing skeleton', () => {
  it('redirects root path to the Login page (Task C2)', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: /log in/i })).toBeInTheDocument();
  });

  it('renders the Registration page on /register (Task C1)', () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: /create account/i })).toBeInTheDocument();
  });
});


//test checking that the form validation works correctly for the login page
describe('LoginPage validation', () => {
  it('shows an error when submitting an empty form', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppRoutes />
      </MemoryRouter>
    );
    //don't type - only click on the Login button
    fireEvent.click(screen.getByRole('button', {name: /log in/i}));

    expect(screen.getByText('Email is required')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
  });

  it('shows error when submitting an invalid email address', () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppRoutes />
      </MemoryRouter>
    );
    const emailInput = screen.getByLabelText(/email/i);
    fireEvent.change(emailInput, { target: { value: 'invalid-email' } });
    fireEvent.click(screen.getByRole('button', {name: /log in/i}));

    expect(screen.getByText('Invalid email format')).toBeInTheDocument();
  });
});


describe('RegisterPage validation', () => {
  it('shows an error when submitting an empty form', () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>
    );
    //don't type - only click on the Create Account button
    fireEvent.click(screen.getByRole('button', {name: /create account/i}));

    expect(screen.getByText('Full name is required')).toBeInTheDocument();
    expect(screen.getByText('Email is required')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /create account/i })).toBeInTheDocument();
  });

  it('shows an error if passwords do not match', () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>
    );
    const passwordInput = screen.getByLabelText(/^password$/i);
    const confirmPasswordInput = screen.getByLabelText(/confirm password/i);
    fireEvent.change(passwordInput, { target: { value: 'password123' } });
    fireEvent.change(confirmPasswordInput, { target: { value: 'differentPassword' } });
    fireEvent.click(screen.getByRole('button', {name: /create account/i}));

    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /create account/i })).toBeInTheDocument();
  });

  it('shows an error when submitting an invalid email address', () => {
    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>
    );
    const emailInput = screen.getByLabelText(/email/i);
    fireEvent.change(emailInput, { target: { value: 'invalid-email' } });
    fireEvent.click(screen.getByRole('button', {name: /create account/i}));

    expect(screen.getByText('Invalid email format')).toBeInTheDocument();
  });
});


describe('Dashboard auth guard', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('redirects to the Login page when sessionStorage is empty', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppRoutes />
      </MemoryRouter>
    );
    expect(sessionStorage.getItem('currentUser')).toBeNull();
    expect(screen.getByRole('heading', { name: /log in/i })).toBeInTheDocument();
  }); 

  it('Greets the user when logged in', () => {
    const currentUser = {id: 1, fullName: 'John Doe', email: 'john.doe@example.com', phone: null, createdAt: '2026-01-01'};
    //saving user sessionStorage before rendering
    sessionStorage.setItem('currentUser', JSON.stringify(currentUser));
    //rendering the dashboard 
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AppRoutes />
      </MemoryRouter>
    );
    expect(screen.getByText(/welcome, john doe!/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /my communities/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /public carpooling communities/i })
    ).toBeInTheDocument();
  });
});
