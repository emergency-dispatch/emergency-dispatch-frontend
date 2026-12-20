import React, { useEffect, useRef, useState } from 'react';
import { API_CONFIG } from '../../config/api';

interface GoogleButtonProps {
  text?: string;
  onSuccess?: (credential: string) => void;
  onError?: (error: string) => void;
  onClickFallback?: () => void;
  onClick?: () => void;
  isLoading?: boolean;
  tabIndex?: number;
}

export const GoogleButton: React.FC<GoogleButtonProps> = ({
  text = 'Đăng nhập với Google',
  onSuccess,
  onError,
  onClickFallback,
  onClick,
  isLoading = false,
  tabIndex,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [gisRendered, setGisRendered] = useState(false);
  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!onSuccessRef.current) return;

    let intervalId: ReturnType<typeof setInterval> | undefined;
    let attempts = 0;
    let rendered = false;

    const renderGoogleBtn = () => {
      if (rendered) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const google = (window as any).google;
      const clientId = API_CONFIG.GOOGLE_CLIENT_ID;

      if (google?.accounts?.id && clientId && containerRef.current) {
        try {
          google.accounts.id.initialize({
            client_id: clientId,
            auto_select: false,
            use_fedcm_for_button: true,
            callback: (response: { credential?: string }) => {
              if (response?.credential) {
                onSuccessRef.current?.(response.credential);
              } else {
                onErrorRef.current?.('Không nhận được mã xác thực từ Google.');
              }
            },
          });

          try {
            google.accounts.id.disableAutoSelect();
          } catch {
            // Ignore if not supported in some contexts
          }

          const width = Math.max(260, Math.min(400, containerRef.current.clientWidth || 380));
          containerRef.current.innerHTML = '';
          google.accounts.id.renderButton(containerRef.current, {
            type: 'standard',
            theme: 'outline',
            size: 'large',
            text: 'signin_with',
            shape: 'rectangular',
            logo_alignment: 'left',
            width,
          });

          if (tabIndex !== undefined) {
            containerRef.current
              .querySelectorAll('iframe, button, [role="button"]')
              .forEach((el) => {
                (el as HTMLElement).tabIndex = tabIndex;
              });
          }

          rendered = true;
          setGisRendered(true);
          if (intervalId) clearInterval(intervalId);
        } catch {
          // Keep custom button as fallback
        }
      }
    };

    renderGoogleBtn();

    if (!rendered) {
      intervalId = setInterval(() => {
        attempts++;
        renderGoogleBtn();
        if (attempts > 30 && intervalId) {
          clearInterval(intervalId);
        }
      }, 300);
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [tabIndex]);

  const handleButtonClick = () => {
    if (isLoading) return;
    if (onClick) {
      onClick();
    } else if (onClickFallback) {
      onClickFallback();
    }
  };

  return (
    <div className="relative w-full">
      {/* Fallback button shown while GIS loads, during loading state, or if GIS is blocked */}
      {(!gisRendered || isLoading) && (
        <button
          type="button"
          onClick={handleButtonClick}
          disabled={isLoading}
          tabIndex={tabIndex}
          className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm border border-slate-300 hover:border-slate-400 shadow-xs hover:shadow-sm transition-all duration-200 flex items-center justify-center gap-3 relative overflow-hidden active:scale-[0.99] disabled:opacity-50 cursor-pointer"
        >
          {isLoading ? (
            <div className="flex items-center gap-2.5">
              <div className="w-4 h-4 border-2 border-red-600 border-t-transparent rounded-full animate-spin" />
              <span className="text-slate-600 text-xs">Đang xác thực Google...</span>
            </div>
          ) : (
            <>
              {/* Official Google 'G' Multi-colored SVG */}
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span className="whitespace-nowrap">{text}</span>
            </>
          )}
        </button>
      )}

      {/* Official visible Google GIS button (un-occluded so browser clickjacking/FedCM checks never block popup) */}
      {onSuccess && (
        <div
          ref={containerRef}
          className={`w-full flex items-center justify-center ${
            !gisRendered || isLoading ? 'hidden' : ''
          }`}
          title={text}
        />
      )}
    </div>
  );
};
