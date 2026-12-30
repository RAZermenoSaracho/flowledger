import { createContext, useContext, useState, type ReactNode } from "react";
import { createMemoryRouter, RouterProvider, type RouterProviderProps } from "react-router-dom";

const Children = createContext<ReactNode>(null);

function Outlet() {
  return useContext(Children);
}

/**
 * `MemoryRouter` for trees that need a data router (`useBlocker`), as `main.tsx` provides. Pass
 * `router` to drive it from the test (e.g. `router.navigate(-1)` for browser Back).
 */
export function TestRouter({
  children,
  initialEntries,
  router
}: {
  children: ReactNode;
  initialEntries?: NonNullable<Parameters<typeof createMemoryRouter>[1]>["initialEntries"];
  router?: RouterProviderProps["router"];
}) {
  const [own] = useState(() => router ?? createTestRouter(initialEntries));
  return (
    <Children.Provider value={children}>
      <RouterProvider router={own} />
    </Children.Provider>
  );
}

/** The router a {@link TestRouter} renders its children in. */
export function createTestRouter(initialEntries?: NonNullable<Parameters<typeof createMemoryRouter>[1]>["initialEntries"]) {
  return createMemoryRouter([{ path: "*", element: <Outlet /> }], { initialEntries });
}
