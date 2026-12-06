import { motion } from "framer-motion";
import Input from "../components/Input";
import { Loader, Lock, Mail, User } from "lucide-react";
import { useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import { toApiError } from "../lib/api/auth.api";
import { useSignupMutation } from "../features/auth/mutations";
import { useBackendStatus } from "../features/health/useBackendStatus";
import toast from "react-hot-toast";
import {
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  compactErrors,
  validateEmail,
  validateName,
  validateNewPassword,
  type FieldErrors,
} from "../features/auth/validation";

type Field = "name" | "email" | "password";

const RegisterPage = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [clientErrors, setClientErrors] = useState<FieldErrors<Field>>({});
  const navigate = useNavigate();

  const { mutateAsync: register, isPending, error } = useSignupMutation();
  const { isDown: isBackendDown } = useBackendStatus();

  const apiError = error ? toApiError(error) : null;
  // Field problems show next to their input; the banner is for everything else.
  const fieldErrors: FieldErrors<Field> = { ...apiError?.fields, ...clientErrors };
  const errorMessage = apiError && !apiError.fields ? apiError.message : null;
  const isEmailTaken = apiError?.code === "EMAIL_TAKEN";

  const handleRegister = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const errors = compactErrors<Field>({
      name: validateName(name),
      email: validateEmail(email),
      password: validateNewPassword(password),
    });
    setClientErrors(errors);
    if (Object.keys(errors).length > 0) return;

    try {
      await register({ email: email.trim(), password, name: name.trim() });
      toast.success("Account created successfully. Please verify your email.");
      navigate("/verify-email", { state: { email: email.trim() } });
    } catch {
      // Shown inline (errorMessage / fieldErrors).
    }
  };

  const clearError = (field: Field) =>
    setClientErrors(({ [field]: _removed, ...rest }) => rest);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="w-full max-w-md overflow-hidden bg-gray-800 bg-opacity-50 shadow-xl rounded-2xl backdrop-blur-xl backdrop-filter"
    >
      <div className="p-8">
        <h2 className="mb-6 text-3xl font-bold text-center text-transparent bg-linear-to-r from-green-400 to-emerald-500 bg-clip-text">
          Create Account
        </h2>

        <form onSubmit={handleRegister}>
          <Input
            icon={User}
            type="text"
            label="Full Name"
            placeholder="Full Name"
            autoComplete="name"
            required
            maxLength={NAME_MAX_LENGTH}
            value={name}
            error={fieldErrors.name}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setName(e.target.value);
              clearError("name");
            }}
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "register-error" : undefined}
          />
          <Input
            icon={Mail}
            type="email"
            label="Email Address"
            placeholder="Email Address"
            autoComplete="email"
            required
            maxLength={EMAIL_MAX_LENGTH}
            value={email}
            error={fieldErrors.email}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setEmail(e.target.value);
              clearError("email");
            }}
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "register-error" : undefined}
          />
          <Input
            icon={Lock}
            type="password"
            label="Password"
            placeholder="Password"
            autoComplete="new-password"
            required
            value={password}
            error={fieldErrors.password}
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              setPassword(e.target.value);
              clearError("password");
            }}
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "register-error" : undefined}
          />
          {errorMessage && (
            <div id="register-error" role="alert" className="mt-2">
              <p className="font-semibold text-red-500">{errorMessage}</p>
              {isEmailTaken && (
                <p className="mt-1 text-sm text-gray-300">
                  Already have an account?{" "}
                  <Link
                    to="/login"
                    state={{ email }}
                    className="text-green-400 hover:underline"
                  >
                    Sign in instead
                  </Link>
                </p>
              )}
            </div>
          )}

          <PasswordStrengthMeter password={password} />

          <motion.button
            className="w-full px-4 py-3 mt-5 font-bold text-white transition duration-200 rounded-lg shadow-lg bg-linear-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 focus:ring-offset-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            type="submit"
            disabled={isPending || isBackendDown}
            title={isBackendDown ? "Server unavailable" : undefined}
            aria-busy={isPending}
          >
            {isPending ? (
              <Loader className="mx-auto animate-spin" size={24} />
            ) : (
              "Sign Up"
            )}
          </motion.button>
        </form>
      </div>
      <div className="flex justify-center px-8 py-4 bg-gray-900 bg-opacity-50">
        <p className="text-sm text-gray-400">
          Already have an account?{" "}
          <Link to={"/login"} className="text-green-400 hover:underline">
            Login
          </Link>
        </p>
      </div>
    </motion.div>
  );
};

export default RegisterPage;
