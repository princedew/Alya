import { create } from "zustand";

type AuthUiState = {
  showPassword: boolean;
  togglePassword: () => void;
  resetPasswordVisibility: () => void;
};

export const useAuthUi = create<AuthUiState>((set) => ({
  showPassword: false,
  togglePassword: () => set((state) => ({ showPassword: !state.showPassword })),
  resetPasswordVisibility: () => set({ showPassword: false }),
}));
