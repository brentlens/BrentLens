import { createClient } from "@/lib/server";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
    try {
        const supabase = await createClient();

        const { price, impact, budget, risk, user_id,note,scenario_name} = await request.json();
        // Save scenario
        const { data, error: dbError } = await supabase
            .from("brent_scenarios")
            .insert({
                price,
                impact,
                budget,
                risk,
                user_id,
                note,
                scenario_name
            })
            .select()
            .single();

        if (dbError) {
            console.error("Scenario insert failed:", dbError);

            return NextResponse.json(
                { message: "Failed to save scenario" },
                { status: 500 }
            );
        }

        return NextResponse.json(
            {
                success: true,
                message: "Scenario saved successfully",
                record: data,
            },
            { status: 201 }
        );

    } catch (error: unknown) {
        console.error("Scenario API error:", error);

        return NextResponse.json(
            { message: "Internal server error" },
            { status: 500 }
        );
    }
}


export async function GET(request: Request) {
    try {
        const supabase = await createClient();
        const { searchParams } = new URL(request.url);
        const userId = searchParams.get("userId");

        if (!userId) {
            return NextResponse.json(
                { message: "User ID is required" },
                { status: 400 }
            );
        }

        // Fetch scenarios
        const { data, error: dbError } = await supabase
            .from("brent_scenarios")
            .select("*")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .limit(5);

        if (dbError) {
            console.error("Database error:", dbError);

            return NextResponse.json(
                { message: "Failed to fetch scenarios" },
                { status: 500 }
            );
        }

        return NextResponse.json(
            {
                success: true,
                message: "Scenarios fetched successfully",
                records: data,
            },
            { status: 200 }
        );

    } catch (error: unknown) {
        console.error("API error:", error);

        return NextResponse.json(
            { message: "Internal server error" },
            { status: 500 }
        );
    }
}