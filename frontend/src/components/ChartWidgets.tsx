'use client';

import dynamic from 'next/dynamic';

const registerCharts = async () => {
  const { Chart, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement, LineElement, PointElement } = await import('chart.js');
  Chart.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend, ArcElement, LineElement, PointElement);
  return Chart;
};

const loadBarChart = async () => {
  await registerCharts();
  const { Bar } = await import('react-chartjs-2');
  return Bar;
};

const loadDoughnutChart = async () => {
  await registerCharts();
  const { Doughnut } = await import('react-chartjs-2');
  return Doughnut;
};

const loadLineChart = async () => {
  await registerCharts();
  const { Line } = await import('react-chartjs-2');
  return Line;
};

const loadPieChart = async () => {
  await registerCharts();
  const { Pie } = await import('react-chartjs-2');
  return Pie;
};

export const DashboardBarChart = dynamic(() => loadBarChart(), { ssr: false });
export const DashboardDoughnutChart = dynamic(() => loadDoughnutChart(), { ssr: false });
export const DashboardLineChart = dynamic(() => loadLineChart(), { ssr: false });
export const DashboardPieChart = dynamic(() => loadPieChart(), { ssr: false });
