import React, { createContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_CONFIG } from '../config/api';
import { authService } from '../services/authService';
import { userService } from '../services/userService';
import { resetRealtimeHubs } from '../services/realtime/incidentHubService';
import { normalizeRole } from '../utils/routeUtils';
import type {
  UserDto,
  UserResponseDto,
  AuthResponseDto,
  LoginRequestDto,
  RegisterRequestDto,
  VerifyEmailDto,
  UpdateProfileDto,
} from '../types/auth';

export interface AuthContextType {
  user: UserDto | UserResponseDto | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isLoggingOut: boolean;
  login: (dto: LoginRequestDto) => Promise<AuthResponseDto>;
  googleLogin: (idToken: string) => Promise<AuthResponseDto>;
  register: (dto: RegisterRequestDto) => Promise<AuthResponseDto>;
  verifyEmail: (dto: VerifyEmailDto) => Promise<boolean>;
  resendVerification: (email: string) => Promise<boolean>;
  logout: (redirectTo?: string) => Promise<void>;
  refreshProfile: () => Promise<UserResponseDto | null>;
  updateProfile: (dto: UpdateProfileDto) => Promise<UserResponseDto>;
}

export const AuthContext: React.Context<AuthContextType | undefined> =
  (import.meta.hot?.data?.authContext as React.Context<AuthContextType | undefined> | undefined) ??
  createContext<AuthContextType | undefined>(undefined);

if (import.meta.hot) {
  import.meta.hot.dispose((data) => {
    data.authContext = AuthContext;
  });
}

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const [user, setUser] = useState<UserDto | UserResponseDto | null>(() => {
    try {
      const cached = localStorage.getItem(API_CONFIG.USER_KEY);
      if (!cached) return null;
      const parsed = JSON.parse(cached) as UserDto | UserResponseDto;
      return { ...parsed, role: normalizeRole(parsed.role) ?? parsed.role };
    } catch {
      return null;
    }
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);

  const saveAuthSession = (authData: AuthResponseDto) => {
    localStorage.setItem(API_CONFIG.TOKEN_KEY, authData.accessToken);
    if (authData.refreshToken) {
      localStorage.setItem(API_CONFIG.REFRESH_TOKEN_KEY, authData.refreshToken);
    }
    if (authData.user) {
      const normalizedUser = { ...authData.user, role: normalizeRole(authData.user.role) ?? authData.user.role };
      localStorage.setItem(API_CONFIG.USER_KEY, JSON.stringify(normalizedUser));
      setUser(normalizedUser);
    }
    // Đăng nhập tài khoản mới: kết nối realtime của tài khoản trước (nếu còn) bị ngắt và nối lại bằng token mới (§47)
    resetRealtimeHubs(true);
  };

  const clearAuthSession = () => {
    localStorage.removeItem(API_CONFIG.TOKEN_KEY);
    localStorage.removeItem(API_CONFIG.REFRESH_TOKEN_KEY);
    localStorage.removeItem(API_CONFIG.USER_KEY);
    localStorage.removeItem('resq_last_reported_time');
    localStorage.removeItem('resq_my_reported_incident_ids');
    // Đăng xuất / phiên hết hạn: ngắt kết nối realtime mang danh tính tài khoản này (§47)
    resetRealtimeHubs(false);
    setUser(null);
    window.dispatchEvent(new CustomEvent('resq_sos_cooldown_started', { detail: { timestamp: 0 } }));
  };

  const refreshProfile = useCallback(async (): Promise<UserResponseDto | null> => {
    const token = localStorage.getItem(API_CONFIG.TOKEN_KEY);
    if (!token) {
      setUser(null);
      return null;
    }

    try {
      const response = await userService.getMe();
      if (response.success && response.data) {
        const normalizedUser = { ...response.data, role: normalizeRole(response.data.role) ?? response.data.role };
        setUser(normalizedUser);
        localStorage.setItem(API_CONFIG.USER_KEY, JSON.stringify(normalizedUser));
        return normalizedUser;
      }
      return null;
    } catch (err) {
      // Chỉ xóa phiên khi backend xác nhận token/tài khoản không hợp lệ (401/403/404),
      // tránh mất đăng nhập do mạng chập chờn hoặc backend đang khởi động lại (5xx / timeout).
      const status = (err as { response?: { status?: number } })?.response?.status;
      const isTransientError = status
        ? status >= 500
        : Boolean((err as { isAxiosError?: boolean })?.isAxiosError);
      if (!isTransientError) {
        clearAuthSession();
      }
      return null;
    }
  }, []);

  // Hydrate user session on app start
  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem(API_CONFIG.TOKEN_KEY);
      if (token) {
        await refreshProfile();
      } else {
        clearAuthSession();
      }
      setIsLoading(false);
    };

    initAuth();
  }, [refreshProfile]);

  const login = async (dto: LoginRequestDto): Promise<AuthResponseDto> => {
    const res = await authService.login(dto);
    if (!res.success || !res.data) {
      throw new Error(res.message || 'Đăng nhập không thành công');
    }
    saveAuthSession(res.data);
    // Optionally fetch full profile
    try {
      await refreshProfile();
    } catch {
      // Keep basic user data if getMe fails temporarily
    }
    return res.data;
  };

  const googleLogin = async (idToken: string): Promise<AuthResponseDto> => {
    const res = await authService.googleLogin(idToken);
    if (!res.success || !res.data) {
      throw new Error(res.message || 'Đăng nhập bằng Google không thành công');
    }
    saveAuthSession(res.data);
    try {
      await refreshProfile();
    } catch {
      // Ignore
    }
    return res.data;
  };

  const register = async (dto: RegisterRequestDto): Promise<AuthResponseDto> => {
    const res = await authService.register(dto);
    if (!res.success || !res.data) {
      throw new Error(res.message || 'Đăng ký tài khoản không thành công');
    }
    // Note: Backend might issue tokens or require verify-email before full access
    if (res.data.accessToken) {
      saveAuthSession(res.data);
    }
    return res.data;
  };

  const verifyEmail = async (dto: VerifyEmailDto): Promise<boolean> => {
    const res = await authService.verifyEmail(dto);
    if (!res.success) {
      throw new Error(res.message || 'Mã xác thực không hợp lệ');
    }
    // Update isEmailVerified if user is already in state
    if (user) {
      const updated = { ...user, isEmailVerified: true };
      setUser(updated);
      localStorage.setItem(API_CONFIG.USER_KEY, JSON.stringify(updated));
    }
    return true;
  };

  const resendVerification = async (email: string): Promise<boolean> => {
    const res = await authService.resendVerification({ email });
    if (!res.success) {
      throw new Error(res.message || 'Không thể gửi lại mã xác thực');
    }
    return true;
  };

  const logout = async (redirectTo: string = '/login') => {
    setIsLoggingOut(true);
    // Immediately navigate away with empty history state to prevent route guards from capturing old path
    navigate(redirectTo, { replace: true, state: {} });

    const refreshToken = localStorage.getItem(API_CONFIG.REFRESH_TOKEN_KEY) || undefined;
    try {
      await authService.logout(refreshToken);
    } catch {
      // Always succeed locally
    } finally {
      clearAuthSession();
      setIsLoggingOut(false);
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).google?.accounts?.id?.disableAutoSelect?.();
      } catch {
        // Ignore if google SDK is not present
      }
    }
  };

  const updateProfile = async (dto: UpdateProfileDto): Promise<UserResponseDto> => {
    const res = await userService.updateProfile(dto);
    if (!res.success || !res.data) {
      throw new Error(res.message || 'Cập nhật hồ sơ không thành công');
    }
    setUser(res.data);
    localStorage.setItem(API_CONFIG.USER_KEY, JSON.stringify(res.data));
    return res.data;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user && !!localStorage.getItem(API_CONFIG.TOKEN_KEY),
        isLoading,
        isLoggingOut,
        login,
        googleLogin,
        register,
        verifyEmail,
        resendVerification,
        logout,
        refreshProfile,
        updateProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
