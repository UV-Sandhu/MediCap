let manager = null;

export const setSimulation = (m) => {
  manager = m;
};

export const getSimulation = () => manager;

export default {
  setSimulation,
  getSimulation
};
