import { useEffect, useRef, useState } from "react";
import type { SessionState, StaffAuth } from "./api";
import { LoginSplit } from "./login-split";
import { Modal } from "./modal";
import { SignInFlow } from "./sign-in-flow";

function Steps({ auth, onDone }: { auth: StaffAuth; onDone: () => void }) {
  const [session, setSession] = useState<{ state: SessionState; methods: string[] }>();
  // The newest callback without making it a dependency: the session is asked once per opening.
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    let current = true;
    void auth.sessionDetails().then((found) => {
      if (!current) return;
      // Already signed in, for example in another tab: go on without asking again.
      if (found.state === "full") done.current();
      else setSession(found);
    });
    return () => {
      current = false;
    };
  }, [auth]);
  // The check takes a few milliseconds; the frame keeps its size meanwhile.
  return session ? (
    <SignInFlow auth={auth} session={session.state} methods={session.methods} onDone={onDone} />
  ) : null;
}

/**
 * The staff sign-in as a dialog: the "Log in" button for the landing header and the dialog it
 * opens. Password first, then the authenticator code, in the same dialog.
 */
export function SignInDialog({
  auth,
  defaultOpen = false,
  onOpenChange,
  onDone,
}: {
  auth: StaffAuth;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onDone: () => void;
}) {
  return (
    <Modal
      trigger="Log in"
      label="Log in"
      wide
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
    >
      {() => (
        <LoginSplit variant="dialog">
          <Steps auth={auth} onDone={onDone} />
        </LoginSplit>
      )}
    </Modal>
  );
}
