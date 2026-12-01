import { useEffect, useId, useRef } from "react";
import "./GoogleAuthButton.css";

const GOOGLE_SCRIPT_ID = "tutorrush-google-identity";
const GOOGLE_SCRIPT_URL = "https://accounts.google.com/gsi/client";

function GoogleAuthButton({ text = "signin_with", onCredential, onError }) {
  const generatedId = useId().replace(/:/g, "");
  const buttonId = `google-auth-${generatedId}`;
  const credentialHandler = useRef(onCredential);
  const errorHandler = useRef(onError);

  credentialHandler.current = onCredential;
  errorHandler.current = onError;

  useEffect(() => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) return undefined;

    let active = true;
    let initialized = false;
    let resizeObserver;

    const renderButton = () => {
      if (!active || !window.google?.accounts?.id) return;
      const container = document.getElementById(buttonId);
      if (!container) return;

      if (!initialized) {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response?.credential) {
              credentialHandler.current?.(response.credential);
            } else {
              errorHandler.current?.("Google sign-in did not complete. Please try again.");
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        initialized = true;
      }

      container.replaceChildren();
      window.google.accounts.id.renderButton(container, {
        type: "standard",
        theme: "outline",
        size: "large",
        text,
        shape: "rectangular",
        logo_alignment: "left",
        width: Math.max(200, Math.min(container.clientWidth || 360, 400)),
      });

      if (!resizeObserver && typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(renderButton);
        resizeObserver.observe(container);
      }
    };

    let script = document.getElementById(GOOGLE_SCRIPT_ID);
    if (window.google?.accounts?.id) {
      renderButton();
    } else if (script) {
      script.addEventListener("load", renderButton, { once: true });
      script.addEventListener("error", () => {
        errorHandler.current?.("Unable to load Google sign-in. Please try again.");
      }, { once: true });
    } else {
      script = document.createElement("script");
      script.id = GOOGLE_SCRIPT_ID;
      script.src = GOOGLE_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = renderButton;
      script.onerror = () => {
        errorHandler.current?.("Unable to load Google sign-in. Please try again.");
      };
      document.head.appendChild(script);
    }

    return () => {
      active = false;
      resizeObserver?.disconnect();
    };
  }, [buttonId, text]);

  if (!import.meta.env.VITE_GOOGLE_CLIENT_ID) return null;

  return (
    <div className="google-auth-wrap">
      <div id={buttonId} className="google-auth-button" />
    </div>
  );
}

export default GoogleAuthButton;
