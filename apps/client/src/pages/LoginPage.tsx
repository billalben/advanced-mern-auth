import { useState } from "react";
import type { FormEvent } from "react";
import { motion } from "framer-motion";
import { Mail, Lock, Loader } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { EMAIL_MAX_LENGTH } from "../features/auth/validation";
import Input from "../components/Input";
import { extractErrorMessage, toApiError } from "../lib/api/auth.api";
import { useLoginMutation } from "../features/auth/mutations";
import { useBackendStatus } from "../features/health/useBackendStatus";

const LoginPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const prefilledEmail =
    (location.state as { email?: string } | null)?.email ?? "";
  const [email, setEmail] = useState(prefilledEmail);
  const [password, setPassword] = useState("");

  const { mutateAsync: login, isPending, error } = useLoginMutation();
  const { isDown: isBackendDown } = useBackendStatus();

  const errorMessage = error ? extractErrorMessage(error) : null;

  const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    try {
      await login({ email, password });
    } catch (err) {
      const apiError = toApiError(err);
      if (apiError.code === "EMAIL_NOT_VERIFIED") {
        toast.error(apiError.message);
        navigate("/verify-email", { state: { email } });
      }
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="w-full max-w-md overflow-hidden bg-gray-800 bg-opacity-50 shadow-xl rounded-2xl backdrop-blur-xl backdrop-filter"
    >
      <div className="p-8">
        <h2 className="mb-6 text-3xl font-bold text-center text-transparent bg-linear-to-r from-green-400 to-emerald-500 bg-clip-text">
          Welcome Back
        </h2>

        <form onSubmit={handleLogin}>
          <Input
            icon={Mail}
            type="email"
            label="Email Address"
            placeholder="Email Address"
            autoComplete="email"
            required
            maxLength={EMAIL_MAX_LENGTH}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "login-error" : undefined}
          />

          <Input
            icon={Lock}
            type="password"
            label="Password"
            placeholder="Password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? "login-error" : undefined}
          />

          <div className="flex items-center mb-6">
            <Link
              to="/forgot-password"
              className="text-sm text-green-400 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          {errorMessage && (
            <p
              id="login-error"
              role="alert"
              className="mb-2 font-semibold text-red-500"
            >
              {errorMessage}
            </p>
          )}

          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            className="w-full px-4 py-3 font-bold text-white transition duration-200 rounded-lg shadow-lg bg-linear-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-offset-2 focus:ring-offset-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
            type="submit"
            disabled={isPending || isBackendDown}
            title={isBackendDown ? "Server unavailable" : undefined}
          >
            {isPending ? (
              <Loader className="w-6 h-6 mx-auto animate-spin" />
            ) : (
              "Login"
            )}
          </motion.button>
        </form>
      </div>

      <div className="flex justify-center px-8 py-4 bg-gray-900 bg-opacity-50">
        <p className="text-sm text-gray-400">
          Don't have an account?{" "}
          <Link to="/register" className="text-green-400 hover:underline">
            Sign up
          </Link>
        </p>
      </div>
    </motion.div>
  );
};
export default LoginPage;
