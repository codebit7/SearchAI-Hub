const { supabase, supabaseDB } = require('../config/supabase');
const bcrypt = require('bcrypt');


const tempRegistrationData = new Map();
const tempLogins = new Map();
const tempPasswordResets = new Map();
const emailRateLimitMessage =
  'Too many requests';

const getOAuthRedirectUrl = (baseUrl, path) => {
  const normalizedBaseUrl = baseUrl || `http://localhost:${process.env.PORT || 3000}`;
  return new URL(path, normalizedBaseUrl).toString();
};

const getOAuthProfile = (authUser) => {
  const metadata = authUser.user_metadata || {};
  const fullName = metadata.full_name || metadata.name || authUser.email?.split('@')[0] || 'Google User';
  const firstName = metadata.given_name || metadata.first_name || fullName.split(/\s+/)[0];
  const lastName =
    metadata.family_name ||
    metadata.last_name ||
    fullName.split(/\s+/).slice(1).join(' ') ||
    '';

  return {
    id: authUser.id,
    email: authUser.email,
    first_name: firstName,
    last_name: lastName,
    full_name: fullName,
    role: 'user',
    email_verified: true
  };
};

const ensureOAuthUser = async (authUser) => {
  const { data: existingUser, error: lookupError } = await supabaseDB
    .from('users')
    .select('*')
    .eq('id', authUser.id)
    .maybeSingle();

  if (lookupError) throw lookupError;
  if (existingUser) return existingUser;

  const profile = getOAuthProfile(authUser);
  const now = new Date().toISOString();
  const { data: createdUser, error: createError } = await supabaseDB
    .from('users')
    .insert({
      ...profile,
      password_hash: null,
      created_at: authUser.created_at || now,
      updated_at: now
    })
    .select()
    .single();

  if (createError) throw createError;
  return createdUser;
};

const initiateGoogleOAuth = async (req, res) => {
  try {
    const backendUrl =
      process.env.BACKEND_URL ||
      `${req.protocol}://${req.get('host')}`;
    const callbackUrl =
      process.env.GOOGLE_OAUTH_CALLBACK_URL ||
      getOAuthRedirectUrl(backendUrl, '/api/auth/google/callback');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: callbackUrl,
        skipBrowserRedirect: true
      }
    });

    if (error) throw error;
    if (!data?.url) throw new Error('Google OAuth URL was not generated');

    return res.redirect(data.url);
  } catch (error) {
    return res.status(400).json({ error: error.message || 'Could not start Google login' });
  }
};

const googleOAuthCallback = (req, res) => {
  const frontendUrl =
    process.env.FRONTEND_URL ||
    (process.env.NODE_ENV === 'production'
      ? 'https://search-ai-hub-theta.vercel.app'
      : 'http://localhost:8080');
  const frontendCallbackUrl = getOAuthRedirectUrl(
    frontendUrl,
    '/auth/google/callback'
  );
  const redirectUrl = new URL(frontendCallbackUrl);

  if (req.query.error) {
    redirectUrl.searchParams.set('error', req.query.error_description || req.query.error);
  } else if (req.query.code) {
    redirectUrl.searchParams.set('code', req.query.code);
  } else {
    redirectUrl.searchParams.set('error', 'Google OAuth callback did not include a code');
  }

  return res.redirect(redirectUrl.toString());
};

const exchangeGoogleOAuthCode = async (req, res) => {
  const { code } = req.body;

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ error: 'Google OAuth code is required' });
  }

  try {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    if (!data?.session || !data?.user) {
      throw new Error('Google OAuth did not return a session');
    }

    const user = await ensureOAuthUser(data.user);

    return res.json({
      user: {
        id: user.id,
        first_name: user.first_name,
        last_name: user.last_name,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        email_verified: user.email_verified,
        created_at: user.created_at,
        userType: 'users'
      },
      session: data.session
    });
  } catch (error) {
    return res.status(400).json({
      error: error.message || 'Google login failed'
    });
  }
};

const enhancedTempStorage = {
  set: (key, value) => {
    tempRegistrationData.set(key, {
      ...value,
      storedAt: Date.now(),
      expiresAt: Date.now() + 30 * 60 * 1000
    });
  },
  
  get: (key) => {
    const item = tempRegistrationData.get(key);
    if (!item) {
      return null;
    }
    
    if (Date.now() > item.expiresAt) {
      tempRegistrationData.delete(key);
      return null;
    }
    
    return item;
  },
  
  delete: (key) => {
    tempRegistrationData.delete(key);
  }
};

const getUserTableAndData = async (email) => {
  try {
    let { data: user, error: userError } = await supabaseDB
      .from('users')
      .select('id, password_hash, role, email_verified, first_name, last_name, full_name, created_at')
      .eq('email', email)
      .single();

    if (user && !userError) {
      return { 
        table: 'users', 
        data: user,
        exists: true 
      };
    }

    let { data: admin, error: adminError } = await supabaseDB
      .from('admins')
      .select('id, password_hash, role, email_verified, first_name, last_name, full_name, created_at')
      .eq('email', email)
      .single();

    if (admin && !adminError) {
      return { 
        table: 'admins', 
        data: admin,
        exists: true 
      };
    }

    return { exists: false };
  } catch (error) {
    return { exists: false };
  }
};

const signUp = async (req, res) => {
  const { firstname, lastname, email, password, confirmpassword } = req.body;

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ error: 'Invalid email format' });
  }

  if (!email || !firstname || !lastname || !password || !confirmpassword) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  if (password !== confirmpassword) {
    return res.status(400).json({ error: 'Passwords do not match' });
  }

  try {
    const { exists } = await getUserTableAndData(email);
    if (exists) {
      return res.status(409).json({ error: 'User/Admin already exists' });
    }

    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          first_name: firstname,
          last_name: lastname,
          full_name: `${firstname} ${lastname}`,
          role: 'user'
        }
      }
    });

    const authUserAlreadyExists =
      signUpError?.code === 'user_already_exists' ||
      signUpData?.user?.identities?.length === 0;

    if (signUpError && !authUserAlreadyExists) {
      throw signUpError;
    }

    enhancedTempStorage.set(email, {
      firstname,
      lastname,
      email,
      password,
      role: 'user'
    });

    if (authUserAlreadyExists) {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email
      });

      if (resendError) throw resendError;
    }

    return res.json({ 
      message: 'OTP sent to email for verification',
      email
    });

  } catch (error) {
    const isRateLimited = error.status === 429 || error.code === 'over_email_send_rate_limit';
    if (!isRateLimited) {
      enhancedTempStorage.delete(email);
    }

    return res.status(isRateLimited ? 429 : 400).json({
      error: isRateLimited
        ? emailRateLimitMessage
        : error.message || 'Registration failed'
    });
  }
};

const resendSignupOTP = async (req, res) => {
  const { email } = req.body;

  if (!email || !enhancedTempStorage.get(email)) {
    return res.status(400).json({
      error: 'Registration session expired. Please start over.'
    });
  }

  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email
    });

    if (error) throw error;

    return res.json({
      message: 'A new verification code has been sent to your email',
      email
    });
  } catch (error) {
    const isRateLimited = error.status === 429 || error.code === 'over_email_send_rate_limit';
    return res.status(isRateLimited ? 429 : 400).json({
      error: isRateLimited
        ? emailRateLimitMessage
        : error.message || 'Failed to resend verification code'
    });
  }
};

const verifyOTP = async (req, res) => {
  const { email, token } = req.body;

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ error: 'Invalid email format' });
  }

  try {
    const storedData = enhancedTempStorage.get(email);
    if (!storedData) {
      return res.status(400).json({ 
        error: 'Registration session expired. Please start over.' 
      });
    }

    const { firstname, lastname, password, role } = storedData;

    const { data: otpData, error: otpError } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'signup'
    });
    
    if (otpError) {
      return res.status(400).json({ 
        error: 'Invalid or expired OTP. Please try again.' 
      });
    }

    const user_id = otpData.user.id;

    const passwordHash = await bcrypt.hash(password, 10);

    const { data: userData, error: userError } = await supabaseDB
      .from('users')
      .insert({
        id: user_id,
        first_name: firstname,
        last_name: lastname,
        full_name: `${firstname} ${lastname}`,
        email: email,
        password_hash: passwordHash,
        role: role || 'user',
        email_verified: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .select()
      .single();

    if (userError) {
      if (userError.code === '23505') {
        enhancedTempStorage.delete(email);
        return res.status(409).json({ 
          error: 'User already completed registration' 
        });
      }
      throw userError;
    }

    enhancedTempStorage.delete(email);
    return res.json({ 
      message: 'Registration complete',
      user: {
        id: userData.id,
        first_name: userData.first_name,
        last_name: userData.last_name,
        full_name: userData.full_name,
        email: userData.email,
        role: userData.role,
        email_verified: userData.email_verified,
        created_at: userData.created_at
      },
      session: otpData.session
    });

  } catch (error) {
    enhancedTempStorage.delete(email);

    return res.status(400).json({ 
      error: error.message || 'Registration failed'
    });
  }
};

const loginWithPasswordAndOTP = async (req, res) => {
  const { email, password } = req.body;

  try {
    const { table, data: user, exists } = await getUserTableAndData(email);

    if (!exists) {
      return res.status(404).json({ error: 'Account not found' });
    }

    if (!user.email_verified) {
      return res.status(403).json({ error: 'Please verify your email first' });
    }

    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    tempLogins.set(email, {
      userId: user.id,
      role: user.role,
      table: table,
      userData: {
        first_name: user.first_name,
        last_name: user.last_name,
        full_name: user.full_name,
        email: user.email,
        created_at: user.created_at
      }
    });

    const { error: otpError } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false
      }
    });

    if (otpError) throw otpError;

    return res.json({ 
      message: 'OTP sent to email',
      userType: table
    });

  } catch (error) {
    tempLogins.delete(email);
    
    return res.status(400).json({ error: error.message });
  }
};

const verifyLoginOTP = async (req, res) => {
  const { email, token } = req.body;

  try {
    const { data, error: otpError } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'email'
    });

    if (otpError) throw otpError;

    const loginData = tempLogins.get(email);
    if (!loginData) {
      throw new Error('Login session expired');
    }

    const { data: user, error: userError } = await supabaseDB
      .from(loginData.table)
      .select('*')
      .eq('id', loginData.userId)
      .single();

    if (userError || !user) {
      throw new Error('User profile not found');
    }

    tempLogins.delete(email);

    return res.json({
      user: {
        id: user.id,
        first_name: user.first_name,
        last_name: user.last_name,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        email_verified: user.email_verified,
        created_at: user.created_at,
        userType: loginData.table
      },
      session: data.session
    });

  } catch (error) {
    tempLogins.delete(email);
    
    return res.status(400).json({ 
      error: error.message,
      details: 'Please try logging in again' 
    });
  }
};

const initiatePasswordReset = async (req, res) => {
  const { email } = req.body;

  try {
    const { table, data: user, exists } = await getUserTableAndData(email);

    if (!exists) {
      return res.status(404).json({ error: 'Account not found' });
    }

    if (!user.email_verified) {
      return res.status(403).json({ error: 'Account not verified. Please verify your account first.' });
    }

    tempPasswordResets.set(email, {
      userId: user.id,
      table: table,
      verified: false
    });

    const { error: otpError } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false
      }
    });

    if (otpError) throw otpError;

    return res.json({ 
      message: 'OTP sent to email for password reset',
      userType: table
    });

  } catch (error) {
    tempPasswordResets.delete(email);
    
    return res.status(400).json({ error: error.message });
  }
};

const verifyPasswordResetOTP = async (req, res) => {
  const { email, token } = req.body;

  try {
    const { error: otpError } = await supabase.auth.verifyOtp({
      email,
      token,
      type: 'email'
    });

    if (otpError) throw otpError;

    const resetData = tempPasswordResets.get(email);
    if (!resetData) {
      throw new Error('Password reset session expired or not found');
    }

    tempPasswordResets.set(email, {
      ...resetData,
      verified: true
    });

    return res.json({ 
      message: 'OTP verified successfully. You can now reset your password.',
      userType: resetData.table
    });

  } catch (error) {
    tempPasswordResets.delete(email);
    
    return res.status(400).json({ error: error.message });
  }
};

const completePasswordReset = async (req, res) => {
  const { email, newPassword, confirmPassword } = req.body;

  try {
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const resetData = tempPasswordResets.get(email);
    if (!resetData || !resetData.verified) {
      return res.status(403).json({ error: 'OTP not verified or session expired' });
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 10);

    const { error: updateError } = await supabaseDB
      .from(resetData.table)
      .update({ 
        password_hash: newPasswordHash,
        updated_at: new Date().toISOString()
      })
      .eq('email', email);

    if (updateError) throw updateError;

    tempPasswordResets.delete(email);

    return res.json({ 
      message: 'Password updated successfully',
      userType: resetData.table
    });

  } catch (error) {
    tempPasswordResets.delete(email);
    
    return res.status(400).json({ error: error.message });
  }
};


module.exports = {
  signUp,
  resendSignupOTP,
  verifyOTP,
  loginWithPasswordAndOTP,
  verifyLoginOTP,
  initiatePasswordReset,
  verifyPasswordResetOTP,
  completePasswordReset,
  initiateGoogleOAuth,
  googleOAuthCallback,
  exchangeGoogleOAuthCode,
  getUserTableAndData
};