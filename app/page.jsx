"use client";
import React, { useMemo } from "react";
import { useState, useEffect, useRef } from "react";
import {Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip } from "chart.js";
import {Line} from "react-chartjs-2";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip);


const App = ()=> {

  const [data,setData] = useState([]);
  const [dates,setDates] = useState([]);
  const [selectDate,setSelectDate] = useState("");
  const [selectRow,setSelectRow] = useState(null);
  const [showModal,setShowModal] = useState(false);
  const [sort,setSort] = useState({key : null , direction : 'asc'});
  const chartRef = useRef(null);

  useEffect(()=>{
    const fetchDates = async ()=>{
      try {
        const response = await fetch("http://127.0.0.1:7005/icr/dates");
        const data = response.json();
        setDates(data.dates);
      } catch (error) {
        console.error("Error Fetching Dates!",error);
      }
    }
    fetchDates();
  },[]);

  useEffect(()=>{
    const fetchData = async ()=>{
      if(!selectDate) return;
      try {
        const response = await fetch(`http://127.0.0.1:7005/icr/by-date?date=${selectDate}`);
        const data = response.json();
        setDates(data);
      } catch (error) {
        console.error("Error Fetching Data!",error);
      }
    }
    fetchData();
  },[selectDate]);

  const columns = data.lenght > 0 ? Object.keys(data[0]) : [];

  const filterColumn = columns.filter((col)=>{
    const world_4 = col.substring(0,4);
    const remaining = col.substring(4);
    return world_4 !== "day_" || isNaN(remaining);
  })

  const sortTable = (key) =>{
    if(sort.key===key && sort.direction === "asc"){
      setSort({key, direction : "desc"})
    }else if(sort.key===key && sort.direction === 'desc'){
      setSort({key: null, direction: 'asc'})
    }else 
    {
      setSort({key,direction: 'asc'})
    }   
  }

  const sortData = React.useMemo(()=>{
    if(!sort.key) return data;
    return [...data].sort((a,b)=>{
      const aValue = a[sort.key];
      const bValue = b[sort.key];

      if(aValue === null || bValue === undefined ) return 1;
      if(bValue === null || aValue === undefined ) return -1;

      if(isNaN(aValue) && isNaN(bValue)) {
        return sort.direction === "asc" ? aValue - bValue : bValue - aValue ;
      }

      return sort.direction === 'asc'
        ? String(aValue).localeCompare(String(aValue))
        : String(bValue).localeCompare(String(bValue));
    });
  },[data, sort])

  const chartData = selectRow 
    ? (()=>{
      const labels = [];
      for(let i=1; i<=31; i++){
        labels.push(`day_${i}`);
      }
      labels.push(
        'CR_Day_KPI_Value',
        'next_day_1_current_value',
        'next_day_2_current_value',
        'next_day_3_current_value'  
      );

      const value = labels.map((label)=>selectRow[label]);
      const CR_Color = labels.map((label)=>label === 'CR_Day_KPI_Value' ? 'red' : 'rgba(23, 66, 255, 1)');

      return{
        labels,
        datasets: [
          {
            label: 'RAB Drop Rate (CS)',
            data: value,
            borderColor: 'rgba(0, 66, 255, 1)',
            backgroundColor: 'rgba(37, 99, 235, 0.1)',
            fill: true,
            tension: 0.4,
            pointRadius: 6,
            pointBackgroundColor: CR_Color,
            pointBorderColor: CR_Color,
            pointHoverRadius: 8,
          },
        ],
      };
    })()
    : null;

    const chartOption = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false},
        tooltip: {
          backgroundColor: '#111827',
          titleColor: '#fff',
          bodyColor: '#fff',
          padding: 20,
          titleFont: { size: 14, weight: 'bold' },
          bodyFont: { size: 14 },
          displayColors: false,
          callbacks: { label: (tooltipItem) => `value: ${tooltipItem.raw}`},
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          title: {
            display: true,
            text: 'RAB_Drop_Rate_CS',
            font: { size: 16,  weight: 'bold'},
            color: '#fff',
          },
          ticks: { color: '#fff', font: { size: 13} },
          grid: { color: 'rgba(255, 255, 255, 0.05)'},
        },
      },
    };

    const downloadChart = () => {
      const chart = chartRef.current;
      if (!chart) return;
      const link = document.createElement('a');
      link.download = `${selectRow.element || 'chart'}.png`;
      link.href = chart.toBase64Image();
      link.click();
    };
    
  return (
   <div className="min-h-screen bg-gray-900 text-white p-8">
      <div className="max-w-7xl mx-auto">
        <header className="mb-8">
          <h1 className="text-3xl font-bold mb-3 flex items-center gap-2">📊 KPI Dashboard</h1>
          <p className="text-gray-500 text-sm">Visual analysis of RAB Drop Rate KPIs</p>
        </header>

        <div className="flex items-center gap-4 mb-6">
          <label className="font-semibold text-gray-300">Select Date:</label>
          <select
            value={selectDate}
            onChange={(e) => setSelectDate(e.target.value)}
            className="border border-gray-600 bg-gray-800 text-white p-2 rounded-md focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Choose a date</option>
            {dates.map((date) => (
              <option key={date} value={date}>
                {date}
              </option>
            ))}
          </select>
        </div>

        {selectDate && sortData.length > 0 && (
          <div className="bg-gray-900 rounded-xl shadow-lg border border-gray-700 overflow-hidden">
            <div className="max-h-[500px] overflow-y-auto overflow-x-auto">
              <table className="min-w-max text-sm border border-gray-700 border-collapse">
                <thead className="bg-blue-700 text-gray-100 sticky top-0 z-20">
                  <tr>
                    {filterColumn.map((col, idx) => (
                      <th
                        key={col}
                        onClick={() => SortTable(col)}
                        className={`px-6 py-3 text-left font-semibold border-r border-gray-700 cursor-pointer select-none ${
                          idx === 0 ? "sticky left-0 bg-blue-700" : ""
                        }`}
                      >
                        {col}
                        {sort.key === col && (
                          <span className="ml-1">
                            {sort.direction === "asc"
                              ? "🔼"
                              : sort.direction === "desc"
                              ? "🔽"
                              : ""}
                          </span>
                        )}
                      </th>
                    ))}
                    <th className="px-6 py-3 font-semibold text-left bg-blue-800">Chart</th>
                  </tr>
                </thead>
                <tbody>
                  {sortData.map((row, i) => (
                    <tr
                      key={i}
                      className={`${
                        i % 2 === 0 ? "bg-gray-700" : "bg-gray-800"
                      }`}
                    >
                      {filterColumn.map((col, idx) => (
                        <td
                          key={col}
                          className={`px-4 py-2 border border-gray-700 text-gray-200 whitespace-nowrap ${
                            idx === 0 ? "sticky left-0 bg-gray-800 text-blue-400 font-medium" : ""
                          }`}
                        >
                          {row[col]}
                        </td>
                      ))}
                      <td className="px-4 py-2 border-b border-gray-700">
                        <button
                          onClick={() => {
                            setSelectRow(row);
                            setShowModal(true);
                          }}
                          className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1 rounded-md transition"
                        >
                          Show Chart
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {showModal && selectRow && (
          <div className="fixed inset-0 bg-black bg-opacity-70 flex items-center justify-center z-50">
            <div className="bg-gray-900 border border-gray-700 p-6 rounded-2xl w-[90%] max-w-[1400px] relative shadow-2xl">
              <button
                className="absolute top-4 left-4 text-blue-400 hover:text-blue-200 text-lg"
                onClick={() => setShowModal(false)}
              >
                ← Back to Table
              </button>

              <button
                onClick={downloadChart}
                className="absolute top-4 right-4 bg-blue-800 hover:bg-blue-500 text-white px-4 py-2 rounded-lg shadow-md transition"
              >
                ⬇️ Download Chart
              </button>

              <h2 className="text-2xl font-bold text-center mt-4 text-white">
                KPI Trend for - {selectRow.element}
              </h2>
              <p className="text-center text-gray-400 mt-1">
                CR Number: NWG-OPS-CR-20250715-01519
              </p>

              <div className=" h-[500px] mt-[60px] w-[full]">
                <Line ref={chartRef} data={chartData} options={chartOptions} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
export default App