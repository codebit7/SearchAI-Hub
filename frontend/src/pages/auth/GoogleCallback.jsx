import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

const API_BASE_URL = `${import.meta.env.VITE_API_URL || 'http://localhost:3000'}/api/auth`;

const GoogleCallback = () => {
  const [error, setError] = useState('');
  const exchangeStarted = useRef(false);

  useEffect(() => {
    if (exchangeStarted.current) return;
    exchangeStarted.current = true;

    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const oauthError = params.get('error');

    if (oauthError) {
      setError(oauthError);
      return;
    }

    if (!code) {
      setError('Google OAuth callback did not include a code');
      return;
    }

    const exchangeCode = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/google/callback`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ code })
        });
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || 'Google login failed');
        }

        if (data.session) {
          localStorage.setItem('access_token', data.session.access_token);
          localStorage.setItem('refresh_token', data.session.refresh_token);
          localStorage.setItem('user', JSON.stringify(data.session.user));
        }
        if (data.user) {
          localStorage.setItem('user_info', JSON.stringify(data.user));
        }

        window.location.assign('/');
      } catch (exchangeError) {
        setError(exchangeError.message || 'Google login failed');
      }
    };

    exchangeCode();
  }, []);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">
            Google login failed
          </h1>
          <p className="mt-2 text-gray-600 dark:text-gray-300">{error}</p>
          <Link
            to="/auth/login"
            className="mt-6 inline-block text-blue-600 dark:text-blue-400 hover:underline"
          >
            Back to login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
      <p className="text-gray-600 dark:text-gray-300">Completing Google login...</p>
    </div>
  );
};

export default GoogleCallback;
