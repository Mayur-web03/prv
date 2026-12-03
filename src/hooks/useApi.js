import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";

// GET helper exposing loading / error / data / retry.
export default function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);

  const retry = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    setTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let alive = true;
    api
      .get(path)
      .then((data) => {
        if (alive) setState({ data, error: null, loading: false });
      })
      .catch((e) => {
        if (alive) setState({ data: null, error: e.message, loading: false });
      });
    return () => {
      alive = false;
    };
  }, [path, tick]);

  return { ...state, retry };
}