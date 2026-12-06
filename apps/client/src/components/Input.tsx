import { useId } from "react";
import type * as React from "react";
import type { InputHTMLAttributes } from "react";

type TProps = {
  icon: React.ElementType;
  label: string;
  /** Field-level error shown under the input and linked for screen readers. */
  error?: string | undefined;
} & InputHTMLAttributes<HTMLInputElement>;

const Input = ({ icon: Icon, label, id, error, ...props }: TProps) => {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const describedBy =
    [props["aria-describedby"], error ? errorId : undefined]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="mb-6">
      <div className="relative">
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none">
          <Icon className="text-green-500 size-5" />
        </div>
        <input
          {...props}
          id={inputId}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy}
          className={`w-full py-2 pl-10 pr-3 text-white placeholder-gray-400 transition duration-200 bg-gray-800 bg-opacity-50 border rounded-lg focus:border-green-500 focus:ring-2 focus:ring-green-500 ${
            error ? "border-red-500" : "border-gray-700"
          }`}
        />
      </div>
      {error && (
        <p id={errorId} className="mt-1 text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
};
export default Input;
