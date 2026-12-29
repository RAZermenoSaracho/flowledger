import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BrandLogo } from "../../components/BrandLogo";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { TextInput } from "../../components/FormField";
import { GoogleOAuthButton } from "../../components/GoogleOAuthButton";
import { routes } from "../../constants/routes";
import { useAuth } from "../../hooks/useAuth";
import { submitOnEnter } from "../../utils/submitOnEnter";

/** New-user registration form. */
export function RegisterPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [isPending, setIsPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isPending) return;
    setError(null);
    setIsPending(true);
    try {
      await auth.register(name, email, password);
      navigate(routes.dashboard);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Registration failed");
      setIsPending(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4 dark:bg-slate-950">
      <Card className="w-full max-w-md">
        <BrandLogo className="mb-6 h-12 w-auto" />
        <h1 className="text-2xl font-bold">Create account</h1>
        <form className="mt-6 grid gap-4" onSubmit={submit}>
          <TextInput label="Name" onKeyDown={submitOnEnter} name="name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required />
          <TextInput label="Email" onKeyDown={submitOnEnter} type="email" name="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <TextInput
            label="Password"
            onKeyDown={submitOnEnter}
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : null}
          <Button type="submit" aria-disabled={isPending}>Create account</Button>
        </form>
        <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
          <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          or
          <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        </div>
        <GoogleOAuthButton />
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">
          Already registered?{" "}
          <Link className="font-semibold text-pine dark:text-emerald-300" to={routes.login}>
            Sign in
          </Link>
        </p>
      </Card>
    </main>
  );
}
