import { Suspense } from "react";
import LoginScreen from "@/app/components/LoginScreen";

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginScreen />
    </Suspense>
  );
}
