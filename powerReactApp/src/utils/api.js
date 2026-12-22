// Fetch data from the server
const fetchData = async () => {
  try {
    const response = await fetch("/api");
    if (!response.ok) {
      const error = new Error(`HTTP error! Status: ${response.status}`);
      error.status = response.status;
      throw error;
    }
    const data = await response.json();
    return data;
  } catch (error) {
    console.error("Error fetching data:", error);
    throw error;
  }
};

// Which ENTSO-E attempt the server is on (0 = not fetching)
const fetchServerStatus = async () => {
  const response = await fetch("/api/status");
  if (!response.ok) {
    throw new Error(`HTTP error! Status: ${response.status}`);
  }
  return response.json();
};

export { fetchData, fetchServerStatus };
