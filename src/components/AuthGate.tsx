import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Smartphone,
  Sprout,
  UserCheck,
} from 'lucide-react';
import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { api, setAuthToken } from '../utils/api';
import { InvitePreviewInfo, UserAccount } from '../types/agro';
import ricePaddyBanner from '../assets/images/rice_paddy_banner_1795657793243.jpg';

interface AuthGateProps {
  onAuthenticated: (user: UserAccount) => void;
  initialError?: string | null;
  inviteToken?: string | null;
  onInviteConsumed?: () => void;
}

function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /WhatsApp|FBAN|FBAV|Instagram|Line\/|MicroMessenger|\bwv\b/i.test(ua);
}

export const AuthGate: React.FC<AuthGateProps> = ({
  onAuthenticated,
  initialError = null,
  inviteToken = null,
  onInviteConsumed,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  const [inviteLoading, setInviteLoading] = useState(Boolean(inviteToken));
  const [invitePreview, setInvitePreview] = useState<InvitePreviewInfo | null>(null);

  // Direct credential invite signup (recommended for mobile / WhatsApp)
  const [displayName, setDisplayName] = useState('');
  const [inviteIdentifier, setInviteIdentifier] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [showInvitePassword, setShowInvitePassword] = useState(false);
  const [showGoogleInviteOption, setShowGoogleInviteOption] = useState(false);

  // Normal screen: Encargado credential login toggle
  const [showEncargadoLogin, setShowEncargadoLogin] = useState(false);
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const isInAppWebView = useMemo(() => detectInAppBrowser(), []);

  useEffect(() => {
    setError(initialError);
  }, [initialError]);

  // Complete mobile Google redirect sign-in if browser returned from signInWithRedirect
  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        setLoading(true);
        try {
          const idToken = await result.user.getIdToken(true);
          setAuthToken(idToken);
          if (inviteToken) {
            const res = await api.acceptInvite(
              inviteToken,
              displayName.trim() || result.user.displayName || ''
            );
            onInviteConsumed?.();
            onAuthenticated(res.user);
          } else {
            const res = await api.me();
            onAuthenticated(res.user);
          }
        } catch (err: any) {
          if (active) {
            setError(
              err?.message ||
                'No se pudo completar el acceso después de volver de Google.'
            );
          }
        } finally {
          if (active) setLoading(false);
        }
      })
      .catch(() => {
        // ignore stale redirect state
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  useEffect(() => {
    if (!inviteToken) {
      setInvitePreview(null);
      setInviteLoading(false);
      return;
    }

    let cancelled = false;
    setInviteLoading(true);
    setError(null);

    if (auth.currentUser?.displayName && !displayName) {
      setDisplayName(auth.currentUser.displayName);
    }

    api
      .validateInvite(inviteToken)
      .then((res) => {
        if (!cancelled) {
          setInvitePreview(res);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setInvitePreview({
            valid: false,
            reason:
              err?.message ||
              'No se pudo verificar el enlace de invitación.',
            label: '',
            farmNames: [],
            hasPumpAccess: false,
            expiresAt: null,
            remainingUses: 0,
          });
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInviteLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const mapGoogleError = (err: any, context: 'login' | 'invite') => {
    const code = String(err?.code || '');
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return 'Inicio de sesión con Google cancelado.';
    }
    if (code === 'auth/unauthorized-domain') {
      return context === 'invite'
        ? 'Usa el registro directo con teléfono/usuario y clave arriba (no requiere Google en este dominio).'
        : 'Este dominio no está autorizado para Google Sign-In.';
    }
    if (code === 'auth/popup-blocked') {
      return 'El navegador bloqueó la ventana de Google. Permite ventanas emergentes o usa tu teléfono/usuario y clave.';
    }
    return err?.message || 'No se pudo conectar con Google.';
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      try {
        const credential = await signInWithPopup(auth, googleAuthProvider);
        const token = await credential.user.getIdToken();
        setAuthToken(token);
        const res = await api.me();
        onAuthenticated(res.user);
      } catch (popupErr: any) {
        if (String(popupErr?.code || '') === 'auth/popup-blocked' && !isInAppWebView) {
          await signInWithRedirect(auth, googleAuthProvider);
          return;
        }
        throw popupErr;
      }
    } catch (err: any) {
      setError(mapGoogleError(err, 'login'));
    } finally {
      setLoading(false);
    }
  };

  const handleDirectInviteSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken) return;
    setError(null);

    const cleanName = displayName.trim();
    const cleanId = inviteIdentifier.trim();
    if (cleanName.length < 2) {
      setError('Escribe tu nombre completo (ej: Juan Pérez).');
      return;
    }
    if (cleanId.length < 3) {
      setError('Escribe tu número de teléfono, usuario o correo.');
      return;
    }
    if (invitePassword.length < 6) {
      setError('Crea una contraseña de al menos 6 caracteres.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.acceptInviteCredentials({
        token: inviteToken,
        displayName: cleanName,
        identifier: cleanId,
        password: invitePassword,
      });
      setAuthToken(res.token);
      onInviteConsumed?.();
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err?.message || 'No se pudo crear tu usuario con este enlace.');
    } finally {
      setLoading(false);
    }
  };

  const handleAcceptInviteWithGoogle = async (forceAccountSwitch = false) => {
    if (!inviteToken) return;
    setError(null);
    setLoading(true);
    try {
      let idToken = '';
      if (forceAccountSwitch && auth.currentUser) {
        await signOut(auth);
      }

      if (!forceAccountSwitch && auth.currentUser) {
        idToken = await auth.currentUser.getIdToken(true);
      } else {
        try {
          const credential = await signInWithPopup(auth, googleAuthProvider);
          idToken = await credential.user.getIdToken();
        } catch (popupErr: any) {
          if (String(popupErr?.code || '') === 'auth/popup-blocked' && !isInAppWebView) {
            await signInWithRedirect(auth, googleAuthProvider);
            return;
          }
          throw popupErr;
        }
      }

      setAuthToken(idToken);
      const res = await api.acceptInvite(inviteToken, displayName.trim());
      onInviteConsumed?.();
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(mapGoogleError(err, 'invite'));
    } finally {
      setLoading(false);
    }
  };

  const handleEncargadoLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!loginIdentifier.trim() || !loginPassword) {
      setError('Ingresa tu teléfono o usuario y tu contraseña.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.encargadoLogin({
        identifier: loginIdentifier.trim(),
        password: loginPassword,
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err?.message || 'Teléfono/usuario o contraseña incorrectos.');
    } finally {
      setLoading(false);
    }
  };

  const currentGoogleEmail = auth.currentUser?.email || '';

  return (
    <div className="min-h-screen bg-[#F7F9F2] flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white border border-[#D4DFC1] rounded-xl overflow-hidden shadow-sm">
        {/* Header con foto de arrozal y verde bosque */}
        <div className="relative bg-[#1F4E23] text-white px-6 py-7 overflow-hidden">
          <img
            src={ricePaddyBanner}
            alt="Campos de arroz"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-25"
          />
          <div className="relative z-10 flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg bg-[#4E7428] border border-[#8BAE5C]/50 flex items-center justify-center shrink-0">
              <Sprout className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight leading-snug">
                CONTROL INTEGRAL DE FINCA ARROCERA
              </h1>
              <p className="text-xs text-[#E2EBD2]">
                {inviteToken
                  ? 'Registro de Encargado de Campo'
                  : 'Administración financiera y operativa'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {inviteToken ? (
            inviteLoading ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-[#546559]">
                <Loader2 className="w-5 h-5 animate-spin text-[#1F4E23]" />
                <span>Verificando enlace de invitación...</span>
              </div>
            ) : invitePreview?.valid ? (
              <>
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1F4E23] bg-[#EBF2DE] border border-[#C6D4B0] px-2.5 py-1 rounded-md">
                    <UserCheck className="w-3.5 h-3.5" />
                    Invitación válida para encargado
                  </div>
                  <h2 className="text-lg font-bold text-[#1F4E23] pt-1">
                    {invitePreview.label || 'Crear cuenta de encargado'}
                  </h2>
                  <p className="text-xs text-[#546559]">
                    Crea tu usuario de acceso limitado para reportar en la bitácora de tu finca asignada.
                  </p>
                </div>

                <div className="bg-[#F5F8F1] border border-[#D4DFC1] rounded-lg p-3 space-y-2 text-xs">
                  <div className="flex items-start gap-2 text-[#1F4E23]">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#4E7428]" />
                    <div>
                      <span className="font-bold">Fincas asignadas: </span>
                      <span>
                        {invitePreview.farmNames && invitePreview.farmNames.length > 0
                          ? invitePreview.farmNames.join(', ')
                          : 'Todas las fincas habilitadas por administración'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 text-[#1F4E23]">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#4E7428]" />
                    <div>
                      <span className="font-bold">Funciones disponibles: </span>
                      <span>
                        Bitácora diaria (chat), Fecha de siembra, Tareaje
                        {invitePreview.hasPumpAccess
                          ? ' y Reloj de la Bomba'
                          : ''}
                        .
                      </span>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 text-[#546559] pt-1 border-t border-[#D4DFC1]">
                    <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#64748B]" />
                    <span className="text-[11px]">
                      Acceso limitado de campo: no muestra gastos, costos, ingresos, liquidaciones ni respaldos.
                    </span>
                  </div>
                </div>

                {error && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {error}
                  </div>
                )}

                <form onSubmit={handleDirectInviteSignup} className="space-y-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="encargado-display-name"
                      className="block text-xs font-bold text-[#1F4E23]"
                    >
                      Tu nombre completo *
                    </label>
                    <input
                      id="encargado-display-name"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Ej: Victor Méndez"
                      className="w-full px-3 py-2.5 text-sm border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] focus:outline-none focus:border-[#4E7428]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="encargado-identifier"
                      className="block text-xs font-bold text-[#1F4E23]"
                    >
                      Teléfono, usuario o correo *
                    </label>
                    <input
                      id="encargado-identifier"
                      type="text"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={inviteIdentifier}
                      onChange={(e) => setInviteIdentifier(e.target.value)}
                      placeholder="Ej: 8095551234 o victor.campo"
                      className="w-full px-3 py-2.5 text-sm border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] focus:outline-none focus:border-[#4E7428]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="encargado-password"
                      className="block text-xs font-bold text-[#1F4E23]"
                    >
                      Crea tu contraseña (mín. 6 caracteres) *
                    </label>
                    <div className="relative">
                      <input
                        id="encargado-password"
                        type={showInvitePassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={invitePassword}
                        onChange={(e) => setInvitePassword(e.target.value)}
                        placeholder="Escribe tu contraseña..."
                        className="w-full px-3 py-2.5 pr-10 text-sm border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] focus:outline-none focus:border-[#4E7428]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowInvitePassword((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#1F4E23] cursor-pointer"
                        aria-label="Mostrar u ocultar contraseña"
                      >
                        {showInvitePassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[46px] bg-[#1F4E23] hover:bg-[#163B1A] text-white font-bold text-sm rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 shadow-2xs"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                    ) : (
                      <UserCheck className="w-4 h-4" />
                    )}
                    <span>{loading ? 'Creando usuario...' : 'Crear mi usuario y entrar'}</span>
                  </button>
                </form>

                <div className="border-t border-[#E2E8F0] pt-3 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowGoogleInviteOption((v) => !v)}
                    className="w-full text-center text-xs font-semibold text-[#4E7428] hover:underline cursor-pointer"
                  >
                    {showGoogleInviteOption
                      ? 'Ocultar acceso con Google'
                      : '¿Prefieres registrarte con tu cuenta de Google?'}
                  </button>

                  {showGoogleInviteOption && (
                    <div className="space-y-2 pt-1">
                      {isInAppWebView && (
                        <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                          Estás abriendo el enlace dentro de WhatsApp o una app interna. Google bloquea ventanas emergentes aquí; usa el formulario verde arriba o toca los 3 puntos y elige <strong>“Abrir en Chrome / Safari”</strong>.
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handleAcceptInviteWithGoogle(false)}
                        className="w-full min-h-[42px] bg-white hover:bg-[#FAFBF7] text-[#1F2937] border border-[#CBD5E1] font-semibold text-xs rounded-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <UserCheck className="w-4 h-4 text-[#1F4E23]" />
                        <span>
                          {currentGoogleEmail
                            ? `Crear usuario con ${currentGoogleEmail}`
                            : 'Continuar con Google'}
                        </span>
                      </button>

                      {currentGoogleEmail && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => void handleAcceptInviteWithGoogle(true)}
                          className="w-full py-1 text-[11px] font-semibold text-[#1F4E23] hover:underline cursor-pointer"
                        >
                          Usar otra cuenta de Google
                        </button>
                      )}
                    </div>
                  )}

                  {onInviteConsumed && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onInviteConsumed()}
                      className="w-full py-1.5 text-[11px] text-[#64748B] hover:text-[#1F4E23] cursor-pointer"
                    >
                      Ya tengo cuenta — ir al inicio de sesión
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold">Enlace de invitación no disponible</div>
                    <div>
                      {invitePreview?.reason ||
                        'Este enlace expiró, fue revocado o ya alcanzó su límite de usos.'}
                    </div>
                  </div>
                </div>

                {onInviteConsumed && (
                  <button
                    type="button"
                    onClick={() => onInviteConsumed()}
                    className="w-full min-h-[44px] bg-[#1F4E23] hover:bg-[#163B1A] text-white font-semibold text-sm rounded-lg cursor-pointer"
                  >
                    Ir al inicio de sesión normal
                  </button>
                )}
              </div>
            )
          ) : (
            <>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-[#1F4E23]">
                  Iniciar Sesión
                </h2>
                <p className="text-xs text-[#546559]">
                  Accede con Google (Administración) o entra con tu usuario de Encargado de Campo.
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {error}
                </div>
              )}

              {!showEncargadoLogin ? (
                <>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleGoogleSignIn}
                    className="w-full min-h-[46px] bg-white hover:bg-[#FAFBF7] text-[#1F2937] border border-[#CBD5E1] font-semibold text-sm rounded-lg transition-colors flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 shadow-2xs"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#1F4E23]" />
                    ) : (
                      <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                        />
                      </svg>
                    )}
                    <span>{loading ? 'Conectando...' : 'Continuar con Google'}</span>
                  </button>

                  <div className="relative flex py-1 items-center">
                    <div className="flex-grow border-t border-[#E2E8F0]" />
                    <span className="shrink mx-3 text-[11px] font-semibold text-[#64748B]">
                      o Encargados
                    </span>
                    <div className="flex-grow border-t border-[#E2E8F0]" />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setShowEncargadoLogin(true);
                    }}
                    className="w-full min-h-[44px] bg-[#EBF2DE] hover:bg-[#DCE7C9] border border-[#B8CCA0] text-[#114C20] font-bold text-xs rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4" />
                    Entrar con Teléfono / Usuario y Clave
                  </button>
                </>
              ) : (
                <form onSubmit={handleEncargadoLoginSubmit} className="space-y-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="login-identifier"
                      className="block text-xs font-bold text-[#1F4E23]"
                    >
                      Teléfono, usuario o correo
                    </label>
                    <input
                      id="login-identifier"
                      type="text"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      placeholder="Ej: 8095551234 o victor.campo"
                      className="w-full px-3 py-2.5 text-sm border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] focus:outline-none focus:border-[#4E7428]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-bold text-[#1F4E23]"
                    >
                      Contraseña
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showLoginPassword ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Tu contraseña..."
                        className="w-full px-3 py-2.5 pr-10 text-sm border border-[#CBD5E1] rounded-lg bg-[#FAFBF7] focus:outline-none focus:border-[#4E7428]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((s) => !s)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#1F4E23] cursor-pointer"
                        aria-label="Mostrar u ocultar contraseña"
                      >
                        {showLoginPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[46px] bg-[#1F4E23] hover:bg-[#163B1A] text-white font-bold text-sm rounded-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-white" />
                    ) : (
                      <KeyRound className="w-4 h-4" />
                    )}
                    <span>{loading ? 'Verificando...' : 'Entrar a mi finca'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setError(null);
                      setShowEncargadoLogin(false);
                    }}
                    className="w-full py-1.5 text-xs font-semibold text-[#64748B] hover:text-[#1F4E23] cursor-pointer"
                  >
                    ← Volver a inicio con Google
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
